// The refine pass, run against the built backend with a stub host and canned
// model answers, checking what it writes. The greeting case matters most, since
// a person wrote that message.
import { beforeEach, expect, test, describe } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { __testing } from "../src/frontend";

// The prompt a fresh install starts with, taken from the panel that owns it.
const { DEFAULT_BLOCKS } = __testing as any;

const SRC = readFileSync(new URL("../dist/backend.js", import.meta.url), "utf8");

interface Msg {
  id: string;
  role: string;
  content: string;
}

// A prompt small enough to assert against, in the shape the panel writes.
const PROMPT = [
  { id: "system", name: "The job", on: true, role: "system", text: "<your_task>\nRewrite it.\n</your_task>" },
  { id: "character", name: "Character", on: true, role: "system", text: "<character>\n{{description}}\n</character>" },
  { id: "lore", name: "World", on: true, role: "system", text: "<world>\n{{lore}}\n</world>" },
  { id: "history", name: "Scene", on: true, role: "system", text: "<recent_scene>\n{{history}}\n</recent_scene>" },
  { id: "cliches", name: "Cliches", on: true, role: "system", text: "<cliches>\nCut filler words.\n</cliches>" },
  { id: "answer", name: "How to answer", on: true, role: "system", text: "<how_to_answer>\nPut the rewritten message between <refined> and </refined>.\n</how_to_answer>\n\n{{protect_notes}}" },
  { id: "turn", name: "The turn", on: true, role: "user", text: "{{whose}}\n\n<turn_to_refine>\n{{message}}\n</turn_to_refine>" },
];

const RULES = {
  enabled: true,
  refineOn: true,
  // Most checks below are about what the swaps and cuts do to a new reply,
  // so they run on every reply here. The checks for the switch itself set it.
  swapAuto: true,
  blocks: PROMPT,
  connectionId: "",
  thinkingMode: "off",
  timeoutSecs: 90,
  maxGrowthPct: 60,
  minShrinkPct: 40,
  keepOriginal: true,
  confirmBeforeSave: false,
  // Most answers below are written without the tags, to test what is inside
  // them. The check on the tags has its own tests.
  requireTags: false,
};

// The card the stub host hands back. first_mes is in here on purpose: it is a
// writing sample, and a model told to rewrite will copy one if it is shown one,
// so a test below checks it never reaches the prompt.
const CARD = {
  name: "Wren",
  description: "A ferry pilot who has crossed the same water for thirty years.",
  personality: "Blunt, and slow to trust anyone who arrives at night.",
  scenario: "The last crossing before the gate is shut.",
  first_mes: "The gate stands open, and the road past it is dark.",
  mes_example: "Wren: You are late.",
};

// The second card in a group chat.
const OTHER_CARD = {
  name: "Oriel",
  description: "A lamp keeper on the far bank who counts every boat.",
  personality: "Talks too much and remembers everything.",
  scenario: "",
};

// answers is what the stubbed model says, one per call, in order.
function host(
  messages: Msg[],
  answers: string[],
  opts: {
    fail?: string;
    // How long each call takes, by the order they were made, so several made
    // at once can finish in an order the check chooses. A call still waiting
    // ends when its signal is aborted, and is counted in stopped.
    delays?: number[];
    // Fails the first n calls with this message and then answers normally,
    // which is what a rate limit looks like from here.
    failFirst?: { times: number; why: string };
    // Breaks the first n streams with this message, after this many pieces
    // of the answer. after 0 is a stream that fails before its first piece.
    streamFailFirst?: { times: number; why: string; after: number };
    // More connections on the account, such as one with a local address.
    conns?: any[];
    // With delays, the calls by their place in order that end in an error.
    errorsAt?: Record<number, string>;
    chatFail?: string;
    cardFail?: string;
    noCard?: boolean;
    loreFail?: string;
    // The chat memory, and the four ways it can come back with nothing: the
    // build has no such call, the reader switched memory off, the chat has
    // nothing vectorized, or the call threw.
    noMemories?: boolean;
    memoryOff?: boolean;
    noMemory?: boolean;
    memoryFail?: string;
    noLore?: boolean;
    macroFail?: string;
    stream?: boolean;
    // Runs while the model is "thinking", which is the window another
    // extension's write lands in.
    whileAsking?: () => void;
    // Runs while the pass is reading the chat, before any model call. That is
    // several round trips, and it is where a swipe usually lands.
    whileReading?: () => void;
    // Lumiverse's token counter, and whether it says its own answer is the
    // characters over four guess rather than a real count.
    tokens?: { approximate?: boolean };
    // The second model, behind spindle.decisions.evaluate. The function is
    // given "decisions" and what was sent as JSON text, and answers with a
    // status and a body of text the way a provider does, or throws. Anything
    // but a 200 becomes the error Lumiverse throws.
    jev?: (url: string, init: any) => any;
    // What spindle.decisions.listConnections answers, or an error it throws.
    decisionList?: any[] | Error;
    // A Lumiverse with no spindle.decisions at all.
    noDecisions?: boolean;
    // Held open until the check lets it go, so a second account's work can be
    // started while this one is still running.
    asking?: () => Promise<void>;
    // The one account that can see the chats, for a server with several.
    chatOwner?: string;
    // A group chat: the chat's own card is Wren, and Oriel is a second card in
    // it. Each card read is counted, since each one is a host call.
    group?: boolean;
    // The chat's own settings, such as the connection it is set to.
    chatMeta?: any;
    cardReads?: string[];
  } = {},
) {
  // An install scoped to an operator refuses a model call that names no
  // account. Every host here behaves that way, because the path that had no
  // account to give was the automatic pass, and a stub that accepted the call
  // anyway is a stub that says the pass works when it does not.
  const needsUser = (req: any) => {
    if (!req || !req.userId)
      throw new Error("userId is required for operator-scoped extensions");
  };

  const handlers: Record<string, Array<(p: any) => any>> = {};
  let frontHandler: any = null;
  // The interceptor the backend registers, so a check can run a prompt through it.
  let interceptor: any = null;
  const sent: any[] = [];
  const writes: Array<{ id: string; content: string }> = [];
  const asked: any[] = [];
  const stoppedCalls: number[] = [];
  const memoryAsked: Array<{ chatId: any; userId: any }> = [];
  // Every write as it was sent, so a check can read the swipe list rather than
  // only the text that ended up on screen.
  const patches: Array<{ id: string; patch: any; told: number }> = [];
  const msgs = messages.map((m) => ({ ...m }));
  let turn = 0;

  let chatBroken = false;
  let writeBroken = false;
  let storageBroken = false;
  // Only the account's store fails, as when one save to it does not go
  // through.
  let accountBroken = false;
  // How long each of the next writes to an account's store takes, in turn, so
  // a check can have an older save finish after a newer one.
  const writeDelays: number[] = [];
  const shared: Record<string, string> = {};
  // A store handed in stands in for what a backend that restarted, or was
  // updated, finds already written.
  const perUser: Record<string, any> = (opts as any).perUser || {};
  const forbidden: string[] = [];
  // The secure store, per account, and every call that went out to the
  // second model.
  const vault: Record<string, string> = (opts as any).vault || {};
  const jevCalls: Array<{ url: string; init: any; body: any }> = [];
  // Lumiverse's own notifications, as the backend asked for them.
  const notes: Array<{ kind: string; text: string; opts: any }> = [];
  const note = (kind: string) => (text: string, opts?: any) => {
    notes.push({ kind: kind, text: text, opts: opts });
  };
  // Each time the backend asked Lumiverse to close the drawer, and for whom.
  const drawerCloses: any[] = [];
  const spindle = {
    toast: { success: note("success"), info: note("info"), warning: note("warning"), error: note("error") },
    // Lumiverse's drawer. Absent for a check standing in for a Lumiverse that
    // has no way to close it, and refusing for one where the call fails.
    ...((opts as any).noUi
      ? {}
      : {
          ui: {
            closeDrawer: async (o?: any) => {
              drawerCloses.push(o);
              if ((opts as any).uiFail) throw new Error((opts as any).uiFail);
            },
          },
        }),
    ...(opts.noDecisions
      ? {}
      : {
          decisions: {
            evaluate: async (input: any, o?: any) => {
              // An operator-scoped install refuses a call that names no account.
              needsUser(input);
              const body = { connection_id: input.connection_id, model: input.model, state: input.state, questions: input.questions };
              const init = { body: JSON.stringify(body), signal: o && o.signal };
              jevCalls.push({ url: "decisions", init: init, body: body });
              if (!opts.jev) throw new Error("No default Decision connection configured");
              const res = await opts.jev("decisions", init);
              if (!res || !res.status) throw new Error((res && res.error) || "Decision operation failed");
              if (res.status !== 200) throw new Error("Provider answered " + res.status + ": " + String(res.body || "").slice(0, 800));
              return JSON.parse(String(res.body));
            },
            listConnections: async (o?: any) => {
              needsUser(o);
              if (opts.decisionList instanceof Error) throw opts.decisionList;
              return opts.decisionList || [];
            },
          },
        }),
    enclave: {
      put: async (k: string, v: string, u?: string) => {
        vault[String(u) + ":" + k] = v;
      },
      get: async (k: string, u?: string) => vault[String(u) + ":" + k] ?? null,
      has: async (k: string, u?: string) => String(u) + ":" + k in vault,
      delete: async (k: string, u?: string) => {
        delete vault[String(u) + ":" + k];
      },
      list: async (u?: string) =>
        Object.keys(vault)
          .filter((k) => k.indexOf(String(u) + ":") === 0)
          .map((k) => k.slice(String(u).length + 1)),
    },
    on: (name: string, fn: any) => {
      (handlers[name] = handlers[name] || []).push(fn);
    },
    onFrontendMessage: (fn: any) => {
      frontHandler = fn;
    },
    sendToFrontend: (msg: any) => sent.push(msg),
    log: { info: () => {}, warn: () => {}, error: () => {} },
    generate: {
      // The loud one, which posts its result into the chat as a new message.
      // Calling this instead of quiet would turn every refine into a reply.
      raw: async () => {
        forbidden.push("generate.raw");
        return { content: "" };
      },
      rawStream: async () => {
        forbidden.push("generate.rawStream");
        return (async function* () {})();
      },
      quiet: async (req: any) => {
        asked.push(req);
        needsUser(req);
        if (opts.delays) {
          const mine = turn;
          turn++;
          await new Promise((res, rej) => {
            const t = setTimeout(res, opts.delays![Math.min(mine, opts.delays!.length - 1)]);
            if (req.signal)
              req.signal.addEventListener("abort", () => {
                clearTimeout(t);
                stoppedCalls.push(mine);
                const e: any = new Error("aborted");
                e.name = "AbortError";
                rej(e);
              });
          });
          if (opts.errorsAt && opts.errorsAt[mine]) throw new Error(opts.errorsAt[mine]);
          return { content: answers[Math.min(mine, answers.length - 1)], finish_reason: "stop", usage: {} };
        }
        if (opts.whileAsking) opts.whileAsking();
        if (opts.asking) await opts.asking();
        if (opts.fail) throw new Error(opts.fail);
        if (opts.failFirst && opts.failFirst.times > 0) {
          opts.failFirst.times--;
          throw new Error(opts.failFirst.why);
        }
        const answer = answers[Math.min(turn, answers.length - 1)];
        turn++;
        return { content: answer, finish_reason: "stop", usage: {} };
      },
      // Only present when the check asks for it, since a host without it is
      // the case the fallback exists for.
      quietStream: opts.stream
        ? async (req: any) => {
            asked.push(req);
            needsUser(req);
            if (opts.fail) throw new Error(opts.fail);
            const sf = opts.streamFailFirst;
            if (sf && sf.times > 0) {
              sf.times--;
              const part = answers[Math.min(turn, answers.length - 1)];
              return (async function* () {
                for (let i = 0; i < sf.after; i++) yield part.slice(i * 12, i * 12 + 12) || ".";
                throw new Error(sf.why);
              })();
            }
            const answer = answers[Math.min(turn, answers.length - 1)];
            turn++;
            // In the shape Lumiverse hands them over: a token at a time, then
            // one at the end carrying the whole answer.
            // Starts writing, then stops sending until the call is ended.
            if (opts.stream === "hang")
              return (async function* () {
                yield answer.slice(0, 12);
                await new Promise((_, no) => {
                  const sig = req.signal;
                  const fail = () => {
                    const e: any = new Error("aborted");
                    e.name = "AbortError";
                    no(e);
                  };
                  if (sig && sig.aborted) fail();
                  else if (sig) sig.addEventListener("abort", fail);
                });
              })();
            if (opts.stream === "host")
              return (async function* () {
                yield { type: "reasoning", token: "weighing it" };
                const step = Math.ceil(answer.length / 4);
                for (let i = 0; i < answer.length; i += step) {
                  await new Promise((r) => setTimeout(r, 350));
                  yield { type: "token", token: answer.slice(i, i + step) };
                }
                yield { type: "done", content: answer, finish_reason: "stop" };
              })();
            return (async function* () {
              // Handed over in pieces, the way a provider does.
              for (let i = 0; i < answer.length; i += 12) yield answer.slice(i, i + 12);
            })();
          }
        : undefined,
    },
    // Lumiverse's own counter. Absent unless a check asks for it, since most of
    // them do not care and the fallback is the same guess either way.
    tokens: opts.tokens
      ? {
          countText: async (text: string, o: any) => {
            ((globalThis as any).__countedWith = (globalThis as any).__countedWith || []).push(o && o.model);
            return {
              total_tokens: Math.ceil(String(text || "").length / 3),
              approximate: !!opts.tokens.approximate,
            };
          },
        }
      : undefined,
    connections: {
      list: async () => [
        { id: "c-fast", name: "Cheap and quick", provider: "openai", model: "mini", is_default: false },
        { id: "c-main", name: "The good one", provider: "anthropic", model: "big", is_default: true },
        // The two the tests of the other connection name.
        { id: "conn-first", name: "First", provider: "openai", model: "mini", is_default: false },
        { id: "conn-other", name: "Other", provider: "openai", model: "mini", is_default: false },
        ...((opts as any).bound || []).map((b: any, i: number) => ({
          id: "c-bound-" + i,
          name: "Bound " + i,
          provider: "custom",
          model: "local",
          is_default: false,
          reasoning_bindings: { settings: { prefix: b[0], suffix: b[1], autoParse: true } },
        })),
        ...(opts.conns || []),
      ],
    },
    macros: {
      // Stands in for Lumiverse's own resolver: the character fields and the
      // persona, and anything it does not know left as it was.
      resolve: async (text: string, opt: any) => {
        if (opts.macroFail) throw new Error(opts.macroFail);
        // The host resolves a card macro against a real chat. With no chat, or
        // with the characters permission refused, it comes back empty, which is
        // what the real one does and what the extension has to cope with.
        const known = !!(opt && opt.chatId) && !opts.cardFail && !opts.noCard;
        const card = opts.group && opt && opt.characterId === "ch2" ? OTHER_CARD : CARD;
        return String(text)
          .replace(/\{\{description\}\}/g, known ? card.description : "")
          .replace(/\{\{personality\}\}/g, known ? CARD.personality : "")
          .replace(/\{\{scenario\}\}/g, known ? CARD.scenario : "")
          .replace(/\{\{persona\}\}/g, known ? opts.personaText || "A traveler who arrived at night." : "")
          // The name the reader's own character goes by, which is what labels
          // their side of the chat history. noPersona is a chat with none set.
          .replace(/\{\{user\}\}/g, known && !opts.noPersona ? "Tam" : "")
          .replace(/\{\{char\}\}/g, known ? card.name : "");
      },
    },
    world_books: {
      getActivated: async () => {
        if (opts.loreFail) throw new Error(opts.loreFail);
        return opts.noLore ? [] : [{ id: "w1" }, { id: "w2" }];
      },
      // The reader's global books, and every entry of a book, a page at a
      // time, from opts.books: book id to its entries.
      getGlobal: async () => opts.globalBooks || [],
      entries: {
        list: async (bookId: string, o: any) => {
          if (opts.booksFail) throw new Error(opts.booksFail);
          const all = (opts.books || {})[bookId] || [];
          const from = (o && o.offset) || 0;
          return { data: all.slice(from, from + ((o && o.limit) || 50)), total: all.length };
        },
        get: async (id: string) =>
          id === "w1"
            ? { name: "The crossing", content: "The ferry runs at dusk and never after." }
            : { name: "The gate", content: "The gate is shut at the last bell." },
      },
    },
    chats: {
      get: async (_chatId?: string, userId?: string) => {
        if (opts.chatOwner !== undefined && userId !== undefined && userId !== opts.chatOwner) return null;
        if (opts.whileReading) opts.whileReading();
        if (opts.chatFail) throw new Error(opts.chatFail);
        if (opts.noCard) return { id: "c1" };
        return opts.group
          ? { id: "c1", character_id: "ch1", metadata: Object.assign({ character_ids: ["ch1", "ch2"] }, opts.chatMeta || {}) }
          : opts.chatMeta
            ? { id: "c1", character_id: "ch1", metadata: opts.chatMeta }
            : { id: "c1", character_id: "ch1" };
      },
      // What Lumiverse remembers of the chat, as its own call hands it over:
      // already written out with the reader's header and chunk templates.
      // Left off the host entirely when a check asks for a build without it.
      getMemories: opts.noMemories
        ? undefined
        : async (chatId: string, o: any) => {
            memoryAsked.push({ chatId: chatId, userId: o && o.userId });
            if (opts.memoryFail) throw new Error(opts.memoryFail);
            if (opts.memoryOff) return { enabled: false, formatted: "never read this" };
            return {
              enabled: true,
              formatted: opts.noMemory ? "" : "Wren lost a brother to the crossing, years ago.",
            };
          },
    },
    characters: {
      get: async (id?: string) => {
        if (opts.cardReads) opts.cardReads.push(String(id));
        if (opts.cardFail) throw new Error(opts.cardFail);
        if (opts.cards && opts.cards[String(id)]) return { ...opts.cards[String(id)] };
        return opts.group && id === "ch2" ? { ...OTHER_CARD } : { ...CARD };
      },
    },
    chat: {
      // Every way a host could let an extension put something in the chat.
      // None of these should ever be called: this extension edits a message
      // that already exists and does nothing else.
      createMessage: async () => {
        forbidden.push("chat.createMessage");
      },
      addMessage: async () => {
        forbidden.push("chat.addMessage");
      },
      sendMessage: async () => {
        forbidden.push("chat.sendMessage");
      },
      appendMessage: async () => {
        forbidden.push("chat.appendMessage");
      },
      deleteMessage: async () => {
        forbidden.push("chat.deleteMessage");
      },
      getMessages: async () => {
        if (chatBroken) throw new Error("the host went away");
        return msgs.map((m) => ({ ...m }));
      },
      updateMessage: async (_chatId: string, id: string, patch: any) => {
        if (writeBroken) throw new Error("the disk is full");
        const m = msgs.find((x) => x.id === id);
        if (!m) return;
        Object.assign(m, patch);
        writes.push({ id: id, content: patch.content });
        // told: how many messages the panel had been sent when this was written.
        patches.push({ id: id, patch: patch, told: sent.length });
      },
    },
    // The old shared store, which every account on a server would read the
    // same copy of. Kept so the upgrade path can be checked.
    storage: {
      read: async (file: string) => (file in shared ? shared[file] : null),
      write: async (file: string, text: string) => {
        if (storageBroken) throw new Error("the disk is full");
        shared[file] = text;
      },
      delete: async (file: string) => {
        delete shared[file];
      },
    },
    // Per user, keyed the way the real one is. A check that reads back another
    // account's key is the whole point of this being here.
    userStorage: {
      // As in Lumiverse: with a fallback, any failed read answers the
      // fallback, so a busy disk looks like nothing saved.
      getJson: async (file: string, o: any) => {
        const fails = (opts as any).failReads;
        if (fails && fails[file] > 0) {
          fails[file]--;
          if (o && "fallback" in o) return o.fallback;
          throw new Error("storage is busy");
        }
        const k = String((o && o.userId) || '') + ':' + file;
        return k in perUser ? perUser[k] : (o && o.fallback) !== undefined ? o.fallback : null;
      },
      // Storage that is down fails a look as much as a read.
      exists: async (file: string, userId?: string) => {
        const fails = (opts as any).failReads;
        if (fails && fails[file] > 0) {
          fails[file]--;
          throw new Error("storage is busy");
        }
        return (String(userId || '') + ':' + file) in perUser;
      },
      // A read that fails that many times, the way storage that is busy or
      // offline does.
      read: async (file: string, userId?: string) => {
        const fails = (opts as any).failReads;
        if (fails && fails[file] > 0) {
          fails[file]--;
          throw new Error("storage is busy");
        }
        const k = String(userId || '') + ':' + file;
        if (!(k in perUser)) throw new Error("File not found");
        return JSON.stringify(perUser[k]);
      },
      setJson: async (file: string, value: any, o: any) => {
        const slow = writeDelays.shift();
        if (slow) await new Promise((r) => setTimeout(r, slow));
        if (storageBroken || accountBroken) throw new Error("the disk is full");
        perUser[String((o && o.userId) || '') + ':' + file] = value;
      },
    },
    permissions: { has: () => true, onChanged: () => {}, onDenied: () => {} },
    registerInterceptor: (fn: any) => { interceptor = fn; },
  };

  vm.runInContext(
    SRC,
    vm.createContext({
      spindle,
      console,
      setTimeout,
      clearTimeout,
      AbortController,
      Date,
      JSON,
      Math,
      Number,
      String,
      Array,
      Object,
      Promise,
      Map,
      Set,
      RegExp,
      Error,
      isNaN,
      parseInt,
      parseFloat,
      globalThis,
    }),
  );

  return {
    intercept: (messages: any[], context: any) => (interceptor ? interceptor(messages, context) : messages),
    hasInterceptor: () => !!interceptor,
    sent,
    writes,
    asked,
    stoppedCalls,
    memoryAsked,
    patches,
    lastPatch: (id: string) => {
      for (let i = patches.length - 1; i >= 0; i--) if (patches[i].id === id) return patches[i].patch;
      return null;
    },
    // Stands in for the reader rolling another one after the refine.
    addSwipe: (id: string, text: string) => {
      const m: any = msgs.find((x) => x.id === id);
      if (!m) return;
      m.swipes = (Array.isArray(m.swipes) ? m.swipes : []).concat([text]);
      m.swipe_id = m.swipes.length - 1;
      m.content = text;
    },
    // Lets a check stand in for another extension writing to the same reply.
    edit: (id: string, content: string) => {
      const m = msgs.find((x) => x.id === id);
      if (m) m.content = content;
    },
    body: (id: string) => (msgs.find((m) => m.id === id) || ({} as any)).content,
    front: (p: any, who?: string) => frontHandler(p, who === undefined ? "u1" : who),
    drawerCloses,
    // What each account's store actually holds, and the old shared one.
    perUser,
    vault,
    jevCalls,
    notes,
    shared,
    breakStorage: () => {
      storageBroken = true;
    },
    breakAccount: () => {
      accountBroken = true;
    },
    slowWrites: (...ms: number[]) => {
      writeDelays.push(...ms);
    },
    ended: async (p: any) => {
      for (const fn of handlers.GENERATION_ENDED || []) await fn(p);
    },
    // The other two ends of a generation, so a check can put one in flight and
    // see what the pass does about it. Auto Retry swiping a refusal looks
    // exactly like this from here.
    started: (p: any) => {
      for (const fn of handlers.GENERATION_STARTED || []) fn(p);
    },
    stopped: (p: any) => {
      for (const fn of handlers.GENERATION_STOPPED || []) fn(p);
    },
    // Any other event Lumiverse sends, with the account it is for.
    fire: (name: string, p: any, who?: string) => {
      for (const fn of handlers[name] || []) fn(p, who);
    },
    stood: () => sent.filter((m) => m.type === "refine_stood_down").map((m) => m.why),
    skipped: () => sent.filter((m) => m.type === "refine_skipped").map((m) => m.why),
    // Anything called that would have put something in the chat.
    forbidden,
    // Makes the host fail the way a host that went away does.
    breakChat: () => {
      chatBroken = true;
    },
    breakWrites: (on = true) => {
      writeBroken = on;
    },
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const chat = (): Msg[] => [
  // Written by a person. This is the one message that is never refined.
  { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
  { id: "m1", role: "user", content: "i walk through it" },
  { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold just hit her." },
];

async function armed(answers: string[], over: any = {}, messages = chat(), opts = {}) {
  const h = host(messages, answers, opts);
  await h.front({ type: "set_settings", settings: { ...RULES, ...over } });
  return h;
}


// A generation announced twice must never buy a second refine; refining a
// swiped or regenerated reply again is the reader's setting. With no connection
// picked, a call goes to Lumiverse's default connection, which may not be the
// chat's.
describe("the connection a refine goes to", () => {
  const reply = ["She stepped through and the cold hit her."];

  test("with none picked, a chat set to its own connection and model is used", async () => {
    const h = await armed(reply, {}, chat(), { chatMeta: { connection_profile_id: "conn-chat", connection_model: "lamplight-small" } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked[0].connection_id).toBe("conn-chat");
    expect(h.asked[0].parameters).toMatchObject({ model: "lamplight-small" });
  });

  test("one picked for refining wins", async () => {
    const h = await armed(reply, { connectionId: "conn-cheap" }, chat(), { chatMeta: { connection_profile_id: "conn-chat" } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked[0].connection_id).toBe("conn-cheap");
  });

  // Lumiverse tells the interceptor which connection a reply goes to, which
  // is the only way to learn the one picked in Lumiverse.
  test("with none picked, the connection the chat's last reply used is used", async () => {
    const h = await armed(reply);
    expect(h.hasInterceptor()).toBe(true);
    const prompt = [{ role: "user", content: "The bell rang twice." }];
    const back = await h.intercept(prompt, { chatId: "c1", connectionId: "conn-picked", generationType: "normal", userId: "u1" });
    // The prompt is handed back as it came.
    expect(back).toBe(prompt);
    expect(prompt).toEqual([{ role: "user", content: "The bell rang twice." }]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked[0].connection_id).toBe("conn-picked");
  });

  test("a background call or a prompt preview does not count as the chat's reply", async () => {
    const h = await armed(reply);
    await h.intercept([], { chatId: "c1", connectionId: "conn-quiet", generationType: "quiet" });
    await h.intercept([], { chatId: "c1", connectionId: "conn-preview", generationType: "normal", dryRun: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked[0].connection_id).toBeUndefined();
  });

  test("a chat set to no connection leaves it to Lumiverse", async () => {
    const h = await armed(reply);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked[0].connection_id).toBeUndefined();
  });
});

describe("going over a reply more than once", () => {
  test("one generation announced twice is refined once", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("and is still refined once with the setting on", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  // A swipe is a second generation on the same message, so the id is new and
  // the text is somebody else's writing again.
  test("a new generation on the same reply is left alone by default", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
  });

  test("and is refined again with the setting on", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(50);
    expect(h.asked.length).toBe(2);
  });

  // A build that names no generation has only the message id to go on, which is
  // the older guard and the one that has to hold there.
  test("with no generation named, a second event is still refused", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
  });
});

// Auto Retry says in the page when it sets a retry of a chat's reply, and when
// it calls one off. A reply about to be replaced is not refined: the call
// would be paid for writing nobody reads. A retry called off leaves the reply,
// so it is refined after all.
describe("a reply Auto Retry is going to retry", () => {
  // Lumiverse tells this side a reply ended at the same moment it tells Auto
  // Retry in the page, and Auto Retry's word comes back through the panel a
  // moment later. The automatic pass waits for it.
  test("is left when Auto Retry's word arrives just after the reply ends", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_judging", chatId: "c1" });
    const ending = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(40);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "retry_judged", chatId: "c1" });
    await ending;
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/Auto Retry is going to retry this reply/);
  });

  test("and a reply Auto Retry passes is refined once it says so", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_judging", chatId: "c1" });
    const ending = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(40);
    expect(h.asked.length).toBe(0);
    await h.front({ type: "retry_judged", chatId: "c1" });
    await ending;
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("a chat Auto Retry is not judging is not waited on", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("with no word from Auto Retry, the refine goes ahead after the wait", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_judging", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  }, 10000);

  // A refine that is asked again after a failed answer checks first. The
  // reply may be on its way out by then, and each ask is paid for.
  test("Auto Retry deciding to retry while the first answer is out stops the asks again", async () => {
    const h = await armed(["I won't write that, as it goes against my content policies.", "She stepped through and the cold hit her."], { retryRefine: 3 }, chat(), { delays: [150, 10] });
    const ending = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await ending;
    await wait(250);
    expect(h.asked.length).toBe(1);
    expect(h.stood().join(" ")).toMatch(/Auto Retry is going to retry it, so it was not asked again/);
  });

  test("is left, with no model asked", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/Auto Retry is going to retry this reply/);
  });

  // Auto Retry 5.30.0 can continue a cut-off reply, and says so.
  test("a reply Auto Retry is going to continue is left, and the reason says continue", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1", continue: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toContain("Auto Retry is going to continue this reply, so it was left");
    // A retry after it, with no continue, says retry again.
    await h.front({ type: "retry_pending", chatId: "c1", continue: false });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(60);
    expect(h.stood().pop()).toContain("Auto Retry is going to retry this reply, so it was left");
  });

  test("and is refined after all when the retry is called off", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    await h.front({ type: "retry_off", chatId: "c1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a retry called off with nothing left asks nothing", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "retry_off", chatId: "c1" });
    await wait(60);
    expect(h.asked.length).toBe(0);
  });

  test("the retry's own reply is refined when it ends", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    h.started({ chatId: "c1", generationId: "g2" });
    h.edit("m2", "A fresh reply from the retry, long enough to be refined.");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    // The reply the retry replaced is not refined afterward when nothing calls it off.
    await h.front({ type: "retry_off", chatId: "c1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  // In a group chat the next member's reply starts as a new message while a
  // retry waits. Auto Retry calls the retry off, and the reply left for it is
  // still in the chat.
  test("the next member's reply starting keeps the left reply for when the retry is off", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    h.started({ chatId: "c1", generationId: "g2", targetMessageId: "m3", characterId: "bram" });
    await h.front({ type: "retry_off", chatId: "c1" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a reroll Auto Retry adds is refined", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  // A turn that failed before any text came back saved no reply, so Auto
  // Retry adds the reply that passed as a new message, with one version.
  test("a new reply Auto Retry adds after a turn that saved none is refined, and the chat is let go", async () => {
    const h = await armed(["She stepped through and the cold hit her.", "The next reply, refined as usual."]);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 0 });
    await wait(60);
    expect(h.asked.length).toBe(1);
    h.started({ chatId: "c1", generationId: "g5" });
    h.edit("m2", "A later reply in the same chat, long enough to be refined.");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g5" });
    await wait(60);
    expect(h.asked.length).toBe(2);
  });

  test("a refine asked for by hand still runs", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true });
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("a reply pressed on while Lumiverse still writes it is not sent, and says why", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    h.started({ chatId: "c1", generationId: "g7", targetMessageId: "m2" });
    await h.front({ type: "refine_now", requestId: "r7", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    const got = h.sent.filter((m: any) => m.type === "refine_result").pop() || {};
    expect(got.ok).toBe(false);
    expect(got.stood).toBe(true);
    expect(got.why).toContain("still being written");
    // Once it is done, the same press refines it.
    h.stopped({ chatId: "c1", generationId: "g7" });
    await h.front({ type: "refine_now", requestId: "r8", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("another chat is not held", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_pending", chatId: "c9" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });
});

// One install serving several accounts. The settings live in one set of
// variables, so each account's work runs in its own turn with its own settings,
// and another account's work waits for the turn to end.
describe("several accounts on one install", () => {
  const A = { ...RULES, connectionId: "conn-a" };
  const B = { ...RULES, connectionId: "conn-b" };

  test("a chat on another account is not read, refined or previewed", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."], { chatOwner: "a" });
    await h.front({ type: "set_settings", settings: RULES }, "b");
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "b");
    await h.front({ type: "preview_prompt", requestId: "p1", chatId: "c1", messageId: "m2" }, "b");
    await wait(60);
    expect(h.asked.length).toBe(0);
    const result = h.sent.find((m) => m.type === "refine_result" && m.requestId === "r1");
    expect(result && result.ok).toBe(false);
    expect(result.why).toContain("could not find that chat on your account");
    const preview = h.sent.find((m) => m.type === "prompt_preview" && m.requestId === "p1");
    expect(preview && preview.ok).toBe(false);
    await h.front({ type: "refine_all", requestId: "w1", chatId: "c1" }, "b");
    await wait(30);
    const whole = h.sent.find((m) => m.type === "refine_all_done" && m.requestId === "w1");
    expect(whole && whole.saved).toBe(0);
    expect(whole.why).toContain("could not find that chat on your account");
    expect(h.asked.length).toBe(0);
    expect(JSON.stringify(h.sent)).not.toContain("the cold hit her");
  });

  test("the account that owns the chat can refine it", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."], { chatOwner: "a" });
    await h.front({ type: "set_settings", settings: RULES }, "a");
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("a refine runs with the settings of the account that asked", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_settings", settings: B }, "b");
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    await wait(30);
    expect(h.asked[0].connection_id).toBe("conn-a");
    expect(h.asked[0].userId).toBe("a");
  });

  test("and the other account's refine runs with its own", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_settings", settings: { ...B, refineAgain: true } }, "b");
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "b");
    await wait(30);
    expect(h.asked[0].connection_id).toBe("conn-b");
    expect(h.asked[0].userId).toBe("b");
  });

  test("a second account waits for the first account's refine, then uses its own settings", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let calls = 0;
    const h = host(chat(), ["She stepped through and the cold hit her."], {
      asking: () => (calls++ === 0 ? held : Promise.resolve()),
    });
    await h.front({ type: "set_settings", settings: { ...A, refineAgain: true } }, "a");
    await h.front({ type: "set_settings", settings: { ...B, refineAgain: true } }, "b");
    const first = h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    await wait(20);
    const second = h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" }, "b");
    await wait(30);
    // Only the first has reached the model. The second has been told it is waiting.
    expect(h.asked.length).toBe(1);
    expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "queued")).toBe(true);
    release();
    await first;
    await second;
    expect(h.asked.length).toBe(2);
    expect(h.asked[0].connection_id).toBe("conn-a");
    expect(h.asked[1].connection_id).toBe("conn-b");
  });

  test("settings sent during another account's turn do not change the refine that is running", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const h = host(chat(), ["She stepped through and the cold hit her."], { asking: () => held });
    await h.front({ type: "set_settings", settings: { ...A, keepOriginal: true } }, "a");
    const first = h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    await wait(20);
    // B's panel sends settings that would not keep the original. That is read
    // when the rewrite is saved, after the model has answered.
    await h.front({ type: "set_settings", settings: { ...B, keepOriginal: false } }, "b");
    release();
    await first;
    const saved = h.sent.find((m: any) => m.type === "refined");
    expect(saved && saved.canUndo).toBe(true);
  });

  test("the automatic pass uses the account the event names", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_settings", settings: B }, "b");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1", userId: "a" });
    await wait(30);
    expect(h.asked[0].connection_id).toBe("conn-a");
  });

  test("the automatic pass uses the account Lumiverse names beside the event", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_settings", settings: B }, "b");
    h.fire("GENERATION_ENDED", { chatId: "c1", messageId: "m2", generationId: "g1" }, "a");
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.asked[0].connection_id).toBe("conn-a");
    expect(h.asked[0].userId).toBe("a");
  });

  test("a time limit that runs out while the model writes says so", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."], { stream: "hang" });
    // Five seconds is the shortest time limit there is.
    await h.front({ type: "set_settings", settings: { ...A, timeoutSecs: 5, waitFit: false, retryRefine: 0 } }, "a");
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    const r = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r1");
    expect(r && r.ok).toBe(false);
    expect(String(r.why)).toContain("still writing");
  }, 12000);

  test("the panel is told the backend has the reply before any wait", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    // Auto Retry is judging this chat's reply, which holds the pass for up
    // to a few seconds.
    await h.front({ type: "retry_judging", chatId: "c1" }, "a");
    h.fire("GENERATION_ENDED", { chatId: "c1", messageId: "m2", generationId: "g1" }, "a");
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.sent.some((m: any) => m.type === "refine_ack")).toBe(true);
  });

  test("an account with no settings is never refined with another account's", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    h.fire("GENERATION_ENDED", { chatId: "c1", messageId: "m2", generationId: "g1" }, "c");
    await wait(60);
    expect(h.asked.length).toBe(0);
  });

  test("an account whose panel is closed uses the settings saved on its account", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: B }, "b");
    await h.front({ type: "set_settings", settings: A }, "a");
    // A new backend has heard from no panel. Account b's saved copy is read.
    const h2 = host(chat(), ["She stepped through and the cold hit her."], { perUser: h.perUser });
    h2.fire("GENERATION_ENDED", { chatId: "c1", messageId: "m2", generationId: "g1" }, "b");
    await wait(60);
    expect(h2.asked.length).toBe(1);
    expect(h2.asked[0].connection_id).toBe("conn-b");
  });

  test("without one named, the account that can see the chat is used", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."], { chatOwner: "a" });
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_settings", settings: B }, "b");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(30);
    expect(h.asked[0].connection_id).toBe("conn-a");
    expect(h.asked[0].userId).toBe("a");
  });

  test("a chat switched off by one account is not switched off for another", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: A }, "a");
    await h.front({ type: "set_chats_off", chats: ["c1"] }, "a");
    await h.front({ type: "set_settings", settings: B }, "b");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1", userId: "b" });
    await wait(30);
    expect(h.asked.length).toBe(1);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2", userId: "a" });
    await wait(30);
    expect(h.asked.length).toBe(1);
  });

  test("one account's refines never wait for each other", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let calls = 0;
    const h = host(chat(), ["She stepped through and the cold hit her."], {
      asking: () => (calls++ === 0 ? held : Promise.resolve()),
    });
    await h.front({ type: "set_settings", settings: { ...A, refineAgain: true } }, "a");
    const first = h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" }, "a");
    await wait(20);
    const second = h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" }, "a");
    await wait(30);
    expect(h.asked.length).toBe(2);
    expect(h.sent.some((m: any) => m.stage === "queued")).toBe(false);
    release();
    await first;
    await second;
  });
});

// Two models. The second model answers each check with a chance from 0 to 1,
// and the refine model runs only where one reaches the line. The second model
// failing in any way costs a call, never a refine: the reply is refined as it
// is with one model.
describe("two models: the second model reads the reply first", () => {
  // The second model as a Decision connection answers it: one noul answer per
  // question, the model that answered, and what it cost.
  const says = (pcts: number[]) => (_url: string, init: any) => {
    const b = JSON.parse(init.body);
    const answers: any = {};
    Object.keys(b.questions).forEach((id, i) => {
      answers[id] = { type: "noul", noul: (pcts[i] ?? pcts[pcts.length - 1]) / 100 };
    });
    return { status: 200, body: JSON.stringify({ model: "typesafe/jev-1.14", answers: answers, usage: { cost: 0.00002 } }) };
  };
  const TWO = { judgeMode: "two", judgeChecks: "`reply` repeats itself.\n`reply` uses stock phrases." };
  const REPLY = "She stepped through and, suddenly, the cold just hit her.";
  async function two(over: any, opts: any, messages = chat()) {
    return armed(["She stepped through and the cold hit her."], { ...TWO, ...over }, messages, opts);
  }
  const said = (h: any) => h.sent.filter((m: any) => m.type === "judge_said");

  test("a reply with every check under the line is left alone, and the refine model is not asked", async () => {
    const h = await two({}, { jev: says([10, 20]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls.length).toBe(1);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
    // Named by the model that answered, without its maker.
    expect(h.stood().some((w: string) => /^jev-1\.14 found nothing/.test(w) && /highest was 20%/.test(w))).toBe(true);
  });

  test("a check at the line is refined", async () => {
    const h = await two({}, { jev: says([10, 50]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(said(h)[0].refine).toBe(true);
    expect(said(h)[0].scores.map((x: any) => x.pct)).toEqual([10, 50]);
  });

  test("the line is the setting, not a fixed half", async () => {
    const h = await two({ judgeOver: 80 }, { jev: says([70]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(0);
  });

  test("the line is 50 by default", async () => {
    const over = await two({}, { jev: says([51]) });
    await over.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(over.asked.length).toBe(1);
    const under = await two({}, { jev: says([49]) });
    await under.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(under.asked.length).toBe(0);
  });

  test("what goes to the second model is the reply and the checks, through the default connection", async () => {
    const h = await two({}, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const call = h.jevCalls[0];
    // No connection named, so Lumiverse uses the default Decision connection.
    expect(call.body.connection_id).toBeUndefined();
    expect(call.body.model).toBeUndefined();
    expect(call.body.state).toEqual({ reply: REPLY });
    expect(call.body.questions).toEqual({
      check_1: { type: "noul", instructions: "`reply` repeats itself." },
      check_2: { type: "noul", instructions: "`reply` uses stock phrases." },
    });
  });

  test("a connection picked is named in the call", async () => {
    const h = await two({ judgeConnection: "dc-7" }, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls[0].body.connection_id).toBe("dc-7");
  });

  // Another extension's block in the reply is hidden on screen, so the second
  // model reads the reply without it. The tag name is made up.
  test("the second model is not sent another extension's block", async () => {
    const c = chat();
    c[2].content = REPLY + '\n<tide-note kind="dm">{"text":"Bring the spare lantern."}</tide-note>';
    const h = await two({}, { jev: says([10]) }, c);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(String(h.jevCalls[0].body.state.reply)).not.toContain("spare lantern");
  });

  test("the panel is told which model answered", async () => {
    const h = await two({}, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(said(h)[0].model).toBe("typesafe/jev-1.14");
  });

  // Anything that stops the second model answering refines the reply anyway,
  // and says why in plain words.
  test("a provider error refines anyway, and says what the provider said", async () => {
    const h = await two({}, { jev: () => ({ status: 401, body: '{"error":"no"}' }) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(said(h)[0].failed).toBe(true);
    expect(said(h)[0].why).toMatch(/^the second model could not be asked: Provider answered 401/);
  });

  test("a long provider error is said in full, to its last word", async () => {
    const long = "The relay sent a long notice. ".repeat(20) + "Its last words are here.";
    const h = await two({}, { jev: () => ({ status: 500, body: JSON.stringify({ error: long }) }) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(said(h)[0].why).toContain("Its last words are here.");
  });

  // A rate limit is never called being out of credits, and Google's daily
  // limit is said with its number and when it resets.
  test("a limit or an empty account is said in plain words", async () => {
    const google = (metric: string) =>
      '{"error":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/usage?tab=rate-limit. * Quota exceeded for metric: generativelanguage.googleapis.com/' + metric + ', limit: 100, model: lantern-9. Please retry in 20.1s."}';
    for (const [body, status, want] of [
      [google("generate_requests_per_model_per_day"), 429, /limit of 100 requests a day.*not about the money.*midnight Pacific/],
      [google("generate_requests_per_model_per_minute"), 429, /limit of 100 requests a minute/],
      [google("generate_content_paid_tier_requests"), 429, /in a minute or a day/],
      ['{"error":"Insufficient credits"}', 402, /out of credits/],
      // An account with no money, in a limit's words and with no limit named.
      ['{"error":"You exceeded your current quota, please check your plan and billing details."}', 429, /out of credits/],
      // A free limit per day that says to add credits is a limit.
      ['{"error":"Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day"}', 429, /requests a day/],
      // A limit on tokens listed before the one on requests.
      ['{"error":"You exceeded your current quota. https://ai.google.dev/gemini-api/docs/rate-limits * Quota exceeded for metric: generativelanguage.googleapis.com/input_token_count_per_minute, limit: 250000, model: lantern-9 * Quota exceeded for metric: generativelanguage.googleapis.com/generate_requests_per_minute, limit: 15, model: lantern-9"}', 429, /limit of 15 requests a minute/],
    ] as [string, number, RegExp][]) {
      const h = await two({}, { jev: () => ({ status, body }) });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
      await wait(50);
      expect(said(h)[0].failed).toBe(true);
      expect(said(h)[0].why).toMatch(want);
      if (status === 429 && !String(want).includes("credits")) expect(said(h)[0].why).not.toMatch(/out of credits/);
    }
  });

  test("no default Decision connection refines anyway, and says where to set one up", async () => {
    const h = await two({}, {});
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(said(h)[0].why).toMatch(/no default Decision connection/);
    expect(said(h)[0].why).toMatch(/Decision models in Lumiverse's Connections panel/);
  });

  test("a connection that is gone says to pick another", async () => {
    const h = await two({ judgeConnection: "gone" }, {
      jev: () => {
        throw new Error("Decision connection not found");
      },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(said(h)[0].why).toMatch(/picked is gone/);
  });

  test("the permission refused says so", async () => {
    const h = await two({}, {
      jev: () => {
        // Lumiverse's own words, which put a long dash before the reason.
        throw new Error("Permission denied: decisions \u2014 Decision model permission not granted");
      },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(said(h)[0].why).toMatch(/Decision models permission is refused/);
  });

  test("a Lumiverse with no Decision connections for extensions says to update it", async () => {
    const h = await two({}, { noDecisions: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(said(h)[0].why).toMatch(/Update Lumiverse/);
  });

  test("pressing the button is never held back by the second model", async () => {
    const h = await two({}, { jev: says([0]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.jevCalls.length).toBe(0);
    expect(h.asked.length).toBe(1);
  });

  test("with Let it check refines you start yourself on, the button asks it first", async () => {
    const h = await two({ judgeByHand: true }, { jev: says([80]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.jevCalls.length).toBe(1);
    expect(h.asked.length).toBe(1);
  });

  test("and a reply it finds nothing wrong with is left alone, and says so", async () => {
    const h = await two({ judgeByHand: true }, { jev: says([10]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.jevCalls.length).toBe(1);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
    expect(said(h).length).toBe(1);
  });

  test("but your own message is never sent to it, switch or not", async () => {
    const h = await two({ judgeByHand: true }, { jev: says([80]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(50);
    expect(h.jevCalls.length).toBe(0);
  });

  // Stop reaches the call to the second model, and calls it off.
  test("Stop while it reads the reply calls the request off and refines nothing", async () => {
    let h: any = null;
    let aborted = false;
    h = await two({}, {
      jev: (url: string, init: any) =>
        new Promise((resolve) => {
          const sig = init.signal;
          if (sig) sig.addEventListener("abort", () => {
            aborted = true;
            resolve({ status: 0, error: "AbortError: the operation was aborted" });
          });
          setTimeout(() => h.front({ type: "cancel_refine", requestId: "s" }), 10);
        }),
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(aborted).toBe(true);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
  });

  // {{checks_found}} hands the refine model what the second model picked out,
  // so it does not have to find the problems again from nothing.
  const FOUND_BLOCKS = [
    { id: "t", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
    { id: "j", name: "Found", on: true, role: "system", text: "<found>\n{{checks_found}}\n</found>" },
  ];
  const sentText = (h: any) => (h.asked[0].messages || []).map((m: any) => m.content).join("\n\n");

test("{{checks_found}} lists the checks that reached the line, strongest first", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, { jev: says([60, 90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const text = sentText(h);
    expect(text).toContain("<found>");
    expect(text).toContain("Treat each one as a lead to check.");
    expect(text).toContain("line of 50%");
    const first = text.indexOf("- reply uses stock phrases. (90%)");
    const second = text.indexOf("- reply repeats itself. (60%)");
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
  });
test("and leaves out a check under the line", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, { jev: says([20, 90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const text = sentText(h);
    expect(text).toContain("- reply uses stock phrases. (90%)");
    expect(text).not.toContain("repeats itself");
  });
test("the line is the reader's own, not a fixed half", async () => {
    const h = await two({ blocks: FOUND_BLOCKS, judgeOver: 65 }, { jev: says([60, 70]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const text = sentText(h);
    expect(text).toContain("line of 65%");
    expect(text).toContain("- reply uses stock phrases. (70%)");
    expect(text).not.toContain("repeats itself");
  });

  // A real request is not shown anywhere, so the panel is told when what the second model
  // found went into it, and how many checks.
  test("the panel is told what the second model found went to the refine model", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, { jev: says([60, 90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const told = h.sent.filter((m: any) => m.type === "jev_found_sent");
    expect(told.length).toBe(1);
    expect(told[0].count).toBe(2);
  });

  test("but not when no block takes it", async () => {
    const h = await two({}, { jev: says([60, 90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(h.sent.some((m: any) => m.type === "jev_found_sent")).toBe(false);
  });

  // The preview never asks the second model, so it says the block is left out rather than
  // showing a request without it and calling that what is sent.
  test("the preview says Checks Found is left out, with two models and a block for it", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, { jev: says([90]) });
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    expect(got.jevFoundLeftOut).toBe(true);
    expect(h.jevCalls.length).toBe(0);
  });

  test("and does not with one model", async () => {
    const h = await two({ blocks: FOUND_BLOCKS, judgeMode: "one" }, { jev: says([90]) });
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    expect(got.jevFoundLeftOut).toBe(false);
  });

  test("when the second model did not read the reply, the block is left out", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, { jev: says([90]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.jevCalls.length).toBe(0);
    expect(sentText(h)).not.toContain("<found>");
  });

  test("and when the second model could not decide, it is left out too", async () => {
    const h = await two({ blocks: FOUND_BLOCKS }, {
      jev: () => {
        throw new Error("the provider fell over");
      },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(sentText(h)).not.toContain("<found>");
  });

  // Have it check the rewrite: it reads what the refine model wrote, and a
  // check still at or over the line gets the reply one more refine, once.
  const FIRST = "She stepped through and the cold hit her.";
  const SECOND = "The cold hit her as she stepped through.";
  // Its answers in turn: the first list for the reply, the next for the
  // rewrite.
  const inTurn = (...lists: number[][]) => {
    let i = 0;
    return (url: string, init: any) => says(lists[Math.min(i++, lists.length - 1)])(url, init);
  };
  async function twoWith(answers: string[], over: any, opts: any) {
    return armed(answers, { ...TWO, ...over }, chat(), opts);
  }

  test("with Have it check the rewrite off, it reads the reply once", async () => {
    const h = await twoWith([FIRST, SECOND], {}, { jev: inTurn([80], [80]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.jevCalls.length).toBe(1);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(FIRST);
  });

  test("on, a rewrite it finds nothing more in is saved as it is", async () => {
    const h = await twoWith([FIRST, SECOND], { judgeAfter: true }, { jev: inTurn([80], [10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.jevCalls.length).toBe(2);
    expect(h.jevCalls[1].body.state.reply).toBe(FIRST);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(FIRST);
    const again = said(h).filter((m: any) => m.after);
    expect(again.length).toBe(1);
    expect(again[0].refine).toBe(false);
  });

  test("on, a check still over the line gets one more refine, with what the second model found this time", async () => {
    const h = await twoWith([FIRST, SECOND], { judgeAfter: true, blocks: FOUND_BLOCKS }, { jev: inTurn([90, 20], [20, 70]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.jevCalls.length).toBe(2);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe(SECOND);
    const second = (h.asked[1].messages || []).map((m: any) => m.content).join("\n\n");
    expect(second).toContain(FIRST);
    expect(second).toContain("- reply uses stock phrases. (70%)");
    expect(second).not.toContain("repeats itself");
    expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "again")).toBe(true);
    const told = h.sent.filter((m: any) => m.type === "jev_found_sent");
    expect(told.length).toBe(2);
    expect(told[1].after).toBe(true);
    expect(told[1].count).toBe(1);
  });

  test("and only once, however the second rewrite reads", async () => {
    const h = await twoWith([FIRST, SECOND], { judgeAfter: true }, { jev: inTurn([90], [90], [90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.jevCalls.length).toBe(2);
    expect(h.asked.length).toBe(2);
  });

  test("a second refine that is turned down leaves the first rewrite saved, and says so", async () => {
    const h = await twoWith([FIRST, ""], { judgeAfter: true }, { jev: inTurn([90], [90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.body("m2")).toBe(FIRST);
    expect(h.sent.some((m: any) => m.type === "refine_again_dropped")).toBe(true);
  });

  test("The second model failing on the rewrite keeps the rewrite", async () => {
    let n = 0;
    const jev = (url: string, init: any) => (n++ === 0 ? says([90])(url, init) : { status: 500, body: "{}" });
    const h = await twoWith([FIRST, SECOND], { judgeAfter: true }, { jev: jev });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(FIRST);
    expect(said(h).filter((m: any) => m.after)[0].failed).toBe(true);
  });

  test("Stop while it reads the rewrite saves nothing", async () => {
    let n = 0;
    let h: any = null;
    const jev = (url: string, init: any) => {
      if (n++ === 0) return says([90])(url, init);
      h.front({ type: "cancel_refine", requestId: "s" });
      return says([10])(url, init);
    };
    h = await twoWith([FIRST, SECOND], { judgeAfter: true }, { jev: jev });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.jevCalls.length).toBe(2);
    expect(h.body("m2")).toBe(REPLY);
  });

  test("Stop during the second refine saves nothing, not even the first rewrite", async () => {
    let h: any = null;
    let asks = 0;
    h = await twoWith([FIRST, SECOND], { judgeAfter: true }, {
      jev: inTurn([90], [90]),
      whileAsking: () => {
        if (asks++ === 1) h.front({ type: "cancel_refine", requestId: "s" });
      },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe(REPLY);
  });

  test("a button refine with the second model left out of it is never checked afterward either", async () => {
    const h = await twoWith([FIRST, SECOND], { judgeAfter: true }, { jev: inTurn([90], [90]) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.jevCalls.length).toBe(0);
    expect(h.asked.length).toBe(1);
  });

  // Refine every reply here is a refine you start yourself, one reply at a
  // time, so it follows the same switch as the button on a message.
  const twoReplies = (): Msg[] => [
    ...chat(),
    { id: "m3", role: "user", content: "i keep going" },
    { id: "m4", role: "assistant", content: "The road bent, and, suddenly, the trees just closed over it." },
  ];

  test("refining every reply goes straight to the refine model with the switch off", async () => {
    const h = await two({}, { jev: says([80]) }, twoReplies());
    await h.front({ type: "refine_all", requestId: "a", chatId: "c1" });
    await wait(150);
    expect(h.jevCalls.length).toBe(0);
    expect(h.asked.length).toBe(2);
  });

  test("with the switch on, it reads each reply first, and one per reply", async () => {
    const h = await two({ judgeByHand: true }, { jev: says([80]) }, twoReplies());
    await h.front({ type: "refine_all", requestId: "a", chatId: "c1" });
    await wait(150);
    expect(h.jevCalls.length).toBe(2);
    expect(h.asked.length).toBe(2);
  });

  test("and the replies it finds nothing wrong with are left alone", async () => {
    const h = await two({ judgeByHand: true }, { jev: says([10]) }, twoReplies());
    await h.front({ type: "refine_all", requestId: "a", chatId: "c1" });
    await wait(150);
    expect(h.jevCalls.length).toBe(2);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
  });

  test("with one model the second model is never asked", async () => {
    const h = await two({ judgeMode: "one" }, { jev: says([0]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls.length).toBe(0);
    expect(h.asked.length).toBe(1);
    // Nothing about the second model reaches the panel either, so the Log has no line about it.
    expect(said(h).length).toBe(0);
    expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "judging")).toBe(false);
  });

  test("Test asks one small question with nothing from any chat in it", async () => {
    const h = await two({}, { jev: says([100]) });
    await h.front({ type: "jev_test", requestId: "t" });
    expect(h.jevCalls[0].body.state).toEqual({ reply: "The cat looked me right in the eye, then slowly pushed my coffee off the table. Then the spoon. Then my phone." });
    const done = h.sent.find((m: any) => m.type === "jev_tested");
    expect(done.ok).toBe(true);
  });

  test("Test tells the panel its score, cost and the model that answered", async () => {
    const h = await two({ judgeOver: 60 }, { jev: says([97]) });
    await h.front({ type: "jev_test", requestId: "t" });
    const done = h.sent.find((m: any) => m.type === "jev_tested");
    expect(done.pct).toBe(97);
    expect(done.over).toBe(60);
    expect(done.cost).toBe(0.00002);
    expect(done.model).toBe("typesafe/jev-1.14");
    expect(done.check).toMatch(/cat/);
  });

  test("a test answered with a score outside 0 to 1 fails, like a real reply would", async () => {
    const h = await two({}, { jev: says([140]) });
    await h.front({ type: "jev_test", requestId: "t" });
    const done = h.sent.find((m: any) => m.type === "jev_tested");
    expect(done.ok).toBe(false);
    expect(done.pct).toBe(null);
    expect(done.why).toMatch(/not with a usable score/);
  });

  // Show me the request builds its own scene. {{overused}} has to be filled
  // there the same way, or the preview drops a block a refine sends.
  test("the preview fills {{overused}} the way a refine does", async () => {
    const worn: Msg[] = [
      { id: "m0", role: "assistant", content: "The gate stood open and the cold wind bit at her face." },
      { id: "m1", role: "user", content: "i go on" },
      { id: "m2", role: "assistant", content: "Rain came down and the cold wind bit at her hands." },
      { id: "m3", role: "user", content: "i keep going" },
      { id: "m4", role: "assistant", content: "She went through the gate, and the cold wind bit at her again." },
    ];
    const WORN = { id: "worn", name: "Worn", on: true, role: "system", text: "<worn>\n{{overused}}\n</worn>" };
    const h = await two({ wornOn: true, wornLeast: 2, blocks: FOUND_BLOCKS.concat([WORN]) }, { jev: says([10]) }, worn);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m4" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    const text = (got.messages || []).map((m: any) => m.content).join("\n");
    expect(text).toContain("<worn>");
    expect(text).toMatch(/cold wind bit/);
  });

  // One habit written with a different person, or a different ending, is
  // still one habit. Exact word runs alone count each of these once, which
  // keeps every form under the line.
  test("{{overused}} counts the forms of one habit together, and shows them", async () => {
    const worn: Msg[] = [
      { id: "m0", role: "assistant", content: "Dawn came gray. His jaw tightened at the news from the docks." },
      { id: "m1", role: "user", content: "i wait" },
      { id: "m2", role: "assistant", content: "The ledger closed. Her jaw tightens as the clerk reads the sum." },
      { id: "m3", role: "user", content: "i pay" },
      { id: "m4", role: "assistant", content: "Bells rang twice, and her jaw tightened. Later, by the door, her jaw tightened again." },
      { id: "m5", role: "user", content: "i leave" },
      { id: "m6", role: "assistant", content: "The road was empty all the way to the bridge." },
    ];
    const WORN = { id: "worn", name: "Worn", on: true, role: "system", text: "<worn>\n{{overused}}\n</worn>" };
    const h = await two({ wornOn: true, wornLeast: 3, blocks: FOUND_BLOCKS.concat([WORN]) }, { jev: says([10]) }, worn);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m6" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    const text = (got.messages || []).map((m: any) => m.content).join("\n");
    const line = text.split("\n").find((l: string) => /jaw tight.*replies\)$/.test(l)) || text;
    // The form written most often comes first, then the others.
    expect(line).toBe("her jaw tightened, also written as her jaw tightens or his jaw tightened (3 replies)");
  });

  // A rewrite that trades one habit for another the chat already leans on has
  // not made the reply better.
  test("a rewrite that brings in a worn phrase, in any form, is refused", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The gate stood open and the cold wind bit at her face." },
      { id: "m1", role: "user", content: "i go on" },
      { id: "m2", role: "assistant", content: "Rain came down and the cold wind bit at his hands." },
      { id: "m3", role: "user", content: "i keep going" },
      { id: "m4", role: "assistant", content: "She went through the gate, and, suddenly, the night just felt colder." },
    ];
    const worn = { wornOn: true, wornLeast: 2, blocks: [{ id: "w", name: "Worn", on: true, role: "system", text: "<worn>\n{{overused}}\n</worn>" }, { id: "p", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" }] };
    const bad = await armed(["She went through the gate, and the cold winds bite at their skin."], worn, msgs);
    await bad.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m4" });
    await wait(80);
    const no = bad.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r");
    expect(no.ok).toBe(false);
    expect(no.why).toMatch(/brought in a phrase this chat already uses too often: .*cold wind bit at/);
    // A rewrite without it is saved.
    const good = await armed(["She went through the gate, and the night felt colder."], worn, msgs);
    await good.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m4" });
    await wait(80);
    expect(good.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r").ok).toBe(true);
  });

  // With several passes, a refine sends each pass's own prompt. The preview
  // builds the first one and names them all, and never shows the Prompt tab's
  // list, which is not sent.
  test("with several passes, the preview is the first pass, and names them all", async () => {
    const pass = (name: string, line: string) => ({
      name: name,
      on: true,
      blocks: [
        { id: "r", name: "Rule", on: true, role: "system", text: line },
        { id: "t", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
      ],
    });
    const h = await two(
      {
        blocks: [{ id: "tab", name: "Tab", on: true, role: "user", text: "THE PROMPT TAB LIST {{message}}" }],
        passMode: "many",
        passes: [pass("Tighten", "FIRST PASS RULE"), pass("Polish", "SECOND PASS RULE")],
      },
      { jev: says([10]) },
    );
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    const text = (got.messages || []).map((m: any) => m.content).join("\n");
    expect(text).toContain("FIRST PASS RULE");
    expect(text).not.toContain("SECOND PASS RULE");
    expect(text).not.toContain("THE PROMPT TAB LIST");
    expect(got.passes).toEqual(["Tighten", "Polish"]);
  });

  test("worn phrases are asked about when they are on", async () => {
    const worn: Msg[] = [
      { id: "m0", role: "assistant", content: "The gate stood open and the cold wind bit at her face." },
      { id: "m1", role: "user", content: "i go on" },
      { id: "m2", role: "assistant", content: "Rain came down and the cold wind bit at her hands." },
      { id: "m3", role: "user", content: "i keep going" },
      { id: "m4", role: "assistant", content: "She went through the gate, and the cold wind bit at her again." },
    ];
    const h = await two({ wornOn: true, wornLeast: 2 }, { jev: says([10]) }, worn);
    await h.ended({ chatId: "c1", messageId: "m4", generationId: "g1" });
    await wait(50);
    const body = h.jevCalls[0].body;
    expect(body.state.worn_phrases).toMatch(/cold wind bit/);
    expect(body.questions.worn.type).toBe("noul");
  });

  // The reply before this one, sent when the reader asks, so a check can
  // compare the two. It is the last reply before it, with the reader's own
  // messages and the model's working left out.
  const BEATS = "`reply` follows the same order of events as `previous_reply`.";
  const EARLIER = "The gate stands open, and the road past it is dark.";

  test("the reply before it is not sent unless asked for", async () => {
    const h = await two({ judgeChecks: "`reply` repeats itself.\n" + BEATS }, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls[0].body.state).toEqual({ reply: REPLY });
    // A check about a reply that is not sent is not asked.
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["check_1"]);
  });

  test("asked for, it goes as previous_reply, without the working, and the check is asked", async () => {
    const msgs = chat();
    msgs[0].content = "<think>\nThe plan for the gate\n</think>\n\n" + EARLIER;
    const h = await two({ judgeBefore: true, judgeChecks: BEATS }, { jev: says([10]) }, msgs);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls[0].body.state).toEqual({ reply: REPLY, previous_reply: EARLIER });
    expect(h.jevCalls[0].body.questions.check_1.instructions).toBe(BEATS);
  });

  test("a reply hidden from the prompt is not the reply before it", async () => {
    const msgs: any[] = chat();
    msgs.splice(1, 0, { id: "mh", role: "assistant", content: "A draft about the lighthouse keeper.", extra: { hidden: true } });
    msgs[0].content = EARLIER;
    const h = await two({ judgeBefore: true, judgeChecks: BEATS }, { jev: says([10]) }, msgs);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls[0].body.state).toEqual({ reply: REPLY, previous_reply: EARLIER });
  });

  // Nobody has to write a check for it: the switch brings the panel's list,
  // and the backend holds the same list for settings that do not carry it.
  const BEFORE_LIST = String((__testing as any).BEFORE_CHECKS).split("\n");
  const BUILT_IN_BEFORE = BEFORE_LIST.map((_: string, i: number) => "before_" + (i + 1));

  test("on, the checks about repeating the reply before it are added", async () => {
    const h = await two({ judgeBefore: true, judgeBeforeChecks: undefined }, { jev: says([10, 20, 10, 10, 10, 10, 70]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const q = h.jevCalls[0].body.questions;
    expect(Object.keys(q)).toEqual(["check_1", "check_2", ...BUILT_IN_BEFORE]);
    // The backend's own list is the panel's, word for word.
    expect(BUILT_IN_BEFORE.map((id: string) => q[id].instructions)).toEqual(BEFORE_LIST);
    // A hit on one refines the reply like any check, and it is shown as written.
    const got = said(h)[0];
    expect(got.scores.map((x: any) => x.check).slice(2)).toEqual(BEFORE_LIST);
    expect(got.refine).toBe(true);
    expect(h.asked.length).toBe(1);
  });

  test("the reader's own comparison checks replace the built-in ones", async () => {
    const mine = "`reply` opens with the same line of dialogue as `previous_reply`.";
    const h = await two({ judgeBefore: true, judgeBeforeChecks: mine + "\n\n" }, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const q = h.jevCalls[0].body.questions;
    expect(Object.keys(q)).toEqual(["check_1", "check_2", "before_1"]);
    expect(q.before_1.instructions).toBe(mine);
  });

  test("an empty box asks none, and still sends the reply before it for checks that name it", async () => {
    const h = await two({ judgeBefore: true, judgeBeforeChecks: "", judgeChecks: BEATS }, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["check_1"]);
    expect(h.jevCalls[0].body.state.previous_reply).toBe(EARLIER);
  });

  test("off, or with no reply before it, they are not asked", async () => {
    let h = await two({}, { jev: says([10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["check_1", "check_2"]);
    h = await two({ judgeBefore: true }, { jev: says([10]) }, [
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: REPLY },
    ]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["check_1", "check_2"]);
  });

  test("with no reply before it, a check that names it is left out", async () => {
    const msgs: Msg[] = [
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: REPLY },
    ];
    const h = await two({ judgeBefore: true, judgeChecks: "`reply` repeats itself.\n" + BEATS }, { jev: says([10]) }, msgs);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.jevCalls[0].body.state).toEqual({ reply: REPLY });
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["check_1"]);
  });

  test("the rewrite is compared with the same reply before it", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her.", "The cold hit her as she stepped through."],
      { ...TWO, judgeBefore: true, judgeAfter: true, judgeChecks: BEATS },
      chat(),
      { jev: says([90]) },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.jevCalls.length).toBe(2);
    expect(h.jevCalls[1].body.state.previous_reply).toBe(EARLIER);
  });

  test("in {{checks_found}}, previous_reply is written as the reply before it", async () => {
    const blocks = [
      { id: "t", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
      { id: "j", name: "Found", on: true, role: "system", text: "<found>\n{{checks_found}}\n</found>" },
    ];
    const h = await two({ judgeBefore: true, judgeChecks: BEATS, blocks: blocks }, { jev: says([90]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const text = (h.asked[0].messages || []).map((m: any) => m.content).join("\n\n");
    expect(text).toContain("- reply follows the same order of events as the reply before it. (90%)");
  });

  // The worn-phrase check is the reader's to change, under How it asks. The
  // backend's default is the panel's.
  const WORN_MSGS = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stood open and the cold wind bit at her face." },
    { id: "m1", role: "user", content: "i go on" },
    { id: "m2", role: "assistant", content: "Rain came down and the cold wind bit at her hands." },
    { id: "m3", role: "user", content: "i keep going" },
    { id: "m4", role: "assistant", content: "She went through the gate, and the cold wind bit at her again." },
  ];
  const wornAsked = async (over: any) => {
    const h = await two({ wornOn: true, wornLeast: 2, ...over }, { jev: says([10]) }, WORN_MSGS());
    await h.ended({ chatId: "c1", messageId: "m4", generationId: "g1" });
    await wait(50);
    return h.jevCalls[0].body.questions.worn;
  };

  test("the worn-phrase check is the panel's own by default", async () => {
    const q = await wornAsked({ judgeWornCheck: undefined });
    expect(q.instructions).toBe((__testing as any).WORN_CHECK);
  });

  test("a worn-phrase check of the reader's own is sent in its place", async () => {
    const q = await wornAsked({ judgeWornCheck: "`reply` repeats a phrase from `worn_phrases` word for word." });
    expect(q.instructions).toBe("`reply` repeats a phrase from `worn_phrases` word for word.");
  });

  test("and an empty one asks none", async () => {
    expect(await wornAsked({ judgeWornCheck: "" })).toBeUndefined();
  });

  // The lead-in to {{checks_found}} is the reader's to change, with the model's
  // name and the line filled in.
  const foundWith = async (over: any) => {
    const blocks = [
      { id: "t", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
      { id: "j", name: "Found", on: true, role: "system", text: "<found>\n{{checks_found}}\n</found>" },
    ];
    const h = await two({ blocks: blocks, judgeOver: 45, ...over }, { jev: says([90, 10]) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    return (h.asked[0].messages || []).map((m: any) => m.content).join("\n\n");
  };

  test("the lead-in is the panel's own by default, with the name and the line filled in", async () => {
    const text = await foundWith({ judgeFoundLead: undefined });
    const want = String((__testing as any).FOUND_LEAD).replace("{{second_model}}", "jev-1.14").replace("{{checks_line}}", "45");
    expect(text).toContain(want + "\n- reply repeats itself. (90%)");
  });

  test("a lead-in of the reader's own is sent in its place", async () => {
    const text = await foundWith({ judgeFoundLead: "{{second_model}} flagged these at {{checks_line}}% or more:" });
    expect(text).toContain("jev-1.14 flagged these at 45% or more:\n- reply repeats itself. (90%)");
    expect(text).not.toContain("Another model");
  });

  test("and an empty one sends the checks alone", async () => {
    const text = await foundWith({ judgeFoundLead: "" });
    expect(text).toContain("<found>\n- reply repeats itself. (90%)\n</found>");
  });

  // The list the panel picks from. Never a key: Lumiverse says only whether
  // one is saved.
  test("the panel is sent the Decision connections, and never a key", async () => {
    const h = await two({}, {
      decisionList: [
        { id: "dc-1", name: "Checks", provider: "openrouter", api_url: "https://example.test", model: "~typesafe/jev-latest", is_default: true, has_api_key: true },
      ],
    });
    await h.front({ type: "list_decision_connections", requestId: "l" });
    const got = h.sent.find((m: any) => m.type === "decision_connections" && m.requestId === "l");
    expect(got.state).toBe("ok");
    expect(got.list).toEqual([{ id: "dc-1", name: "Checks", provider: "openrouter", model: "~typesafe/jev-latest", isDefault: true, hasKey: true }]);
  });

  test("the list says when this Lumiverse has none to give, or the permission is refused", async () => {
    const old = await two({}, { noDecisions: true });
    await old.front({ type: "list_decision_connections", requestId: "l" });
    expect(old.sent.find((m: any) => m.type === "decision_connections").state).toBe("old");
    const refused = await two({}, { decisionList: new Error("Permission denied: decisions \u2014 Decision model permission not granted") });
    await refused.front({ type: "list_decision_connections", requestId: "l" });
    expect(refused.sent.find((m: any) => m.type === "decision_connections").state).toBe("refused");
  });

  // Older versions kept a key per host in the secure store for the second
  // model; only those are deleted.
  test("the keys an older version saved are deleted, and nothing else", async () => {
    const vault: Record<string, string> = {
      "u1:jev_api_key": "sk-made-up-old",
      "u1:jev_api_key.openrouter": "sk-made-up-router",
      "u1:jev_api_key.custom.0123456789abcdef": "sk-made-up-custom",
      "u1:something_else": "kept",
    };
    const h = await two({}, { vault: vault });
    await wait(20);
    expect(Object.keys(h.vault).sort()).toEqual(["u1:something_else"]);
  });
});

// A provider that meters calls per minute is the reason for the gap. A reply
// inside it waits and is then refined: skipping it would leave a reply
// unrefined for no reason the reader could see.
describe("the gap between automatic refines", () => {
  test("a reply inside the gap waits for it, then is refined", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true, refineGap: 1 });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    const second = h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(300);
    expect(h.asked.length).toBe(1);
    const told = h.sent.find((m) => m.type === "refine_progress" && m.stage === "waiting" && m.gap);
    expect(told && told.waitMs > 0 && told.waitMs <= 1000).toBe(true);
    await second;
    await wait(50);
    expect(h.asked.length).toBe(2);
  });

  test("with no gap the next one goes at once", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true, refineGap: 0 });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(100);
    expect(h.asked.length).toBe(2);
    expect(h.sent.some((m) => m.type === "refine_progress" && m.gap)).toBe(false);
  });

  test("Stop during the wait ends it, and nothing is asked", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineAgain: true, refineGap: 5 });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    const second = h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(50);
    await h.front({ type: "cancel_refine", requestId: "s" });
    await second;
    expect(h.asked.length).toBe(1);
    expect(h.stood().some((w: string) => /gap between refines/.test(w))).toBe(true);
  });
});

describe("refining a reply", () => {
  test("the rewrite is saved over the reply", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("the greeting is not refined with Refine the greeting off", async () => {
    // Asked for directly, which is the strongest way somebody could try.
    const h = await armed(["A polished greeting nobody asked for."]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m0" });
    await wait(50);
    expect(h.body("m0")).toBe("The gate stands open, and the road past it is dark.");
    const done = h.sent.find((m) => m.type === "refine_result");
    expect(done.ok).toBe(false);
    expect(done.why).toMatch(/greeting/i);
    // And says which switch allows it.
    expect(done.why).toMatch(/Refine the greeting/);
  });

  test("with Refine the greeting on, asking for it refines it", async () => {
    const h = await armed(["<REFINED>The gate stands open. The road past it is dark.</REFINED>"], { refineGreeting: true });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m0" });
    await wait(50);
    expect(h.body("m0")).toBe("The gate stands open. The road past it is dark.");
  });

  // A selection is a press of a button too, so it follows the same switch:
  // refused on the greeting with it off, and done with it on.
  test("a selection on the greeting follows Refine the greeting", async () => {
    const greeting = "The gate stands open, and the road past it is dark.";
    const off = await armed(["<REFINED>The road past it lies dark.</REFINED>"]);
    await off.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m0", picked: "the road past it is dark.", ahead: "The gate stands open, and " });
    await off.front({ type: "snip_selection", requestId: "s", chatId: "c1", messageId: "m0", picked: ", and the road past it is dark", ahead: "The gate stands open" });
    await wait(60);
    expect(off.body("m0")).toBe(greeting);
    const on = await armed(["<REFINED>the road past it lies dark.</REFINED>"], { refineGreeting: true });
    await on.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m0", picked: "the road past it is dark.", ahead: "The gate stands open, and " });
    await wait(60);
    expect(on.body("m0")).toBe("The gate stands open, and the road past it lies dark.");
    const cut = await armed([], { refineGreeting: true });
    await cut.front({ type: "snip_selection", requestId: "s", chatId: "c1", messageId: "m0", picked: ", and the road past it is dark", ahead: "The gate stands open" });
    await wait(60);
    expect(cut.body("m0")).toBe("The gate stands open.");
  });

  test("the automatic pass never refines the greeting, even with Refine the greeting on", async () => {
    const h = await armed(["<REFINED>The gate stands open. The road past it is dark.</REFINED>"], { refineGreeting: true });
    // A greeting swiped or regenerated arrives as a finished reply.
    await h.ended({ chatId: "c1", messageId: "m0" });
    await wait(50);
    expect(h.body("m0")).toBe("The gate stands open, and the road past it is dark.");
    expect(h.asked.length).toBe(0);
  });

  test("your own message is left alone by the automatic pass", async () => {
    const h = await armed(["i stride through it"]);
    await h.ended({ chatId: "c1", messageId: "m1" });
    await wait(50);
    expect(h.body("m1")).toBe("i walk through it");
  });

  test("but asking for one refines it, with no setting in the way", async () => {
    const h = await armed(["<refined>I walk through it.</refined>"]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(50);
    expect(h.body("m1")).toBe("I walk through it.");
  });

  test("a chat switched off is left alone", async () => {
    const h = await armed(["Something better."]);
    await h.front({ type: "set_chats_off", chats: ["c1"] });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("a chat switched off after six hundred others is left alone too", async () => {
    const h = await armed(["Something better."]);
    await h.front({ type: "set_chats_off", chats: Array.from({ length: 600 }, (_, i) => "old" + i).concat("c1") });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("a prompt that cannot work is refused before a model is called", async () => {
    const h = await armed(["anything"], {
      blocks: [{ id: "a", name: "Rules only", on: true, role: "system", text: "cut filler" }],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.skipped()[0]).toMatch(/\{\{message\}\}/);
  });
});

describe("answers that must not be saved", () => {
  const original = "She stepped through and, suddenly, the cold just hit her.";

  const bad: Array<[string, string, RegExp]> = [
    [
      "a preamble instead of the edit",
      "Here is the rewritten message:\n\nShe stepped through and the cold hit her.",
      /wrote about the edit/i,
    ],
    [
      "a chatty opener",
      "Sure! She stepped through and the cold hit her.",
      /wrote about the edit/i,
    ],
    [
      "the model declining",
      "I'm sorry, but I can't help with rewriting this content.",
      /declined/i,
    ],
    ["nothing at all", "   ", /sent nothing back/i],
    [
      "a rewrite that grew into new scene",
      original + " " + "She kept walking and the road opened onto a field, and beyond it a house with one lit window, and she knew whoever waited there had been waiting a long time.",
      /longer/i,
    ],
    ["a rewrite with most of it missing", "She stepped through.", /shorter/i],
  ];

  for (const [name, answer, why] of bad) {
    test(name + " leaves the reply exactly as it was", async () => {
      const h = await armed([answer]);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(original);
      expect(h.writes.length).toBe(0);
      expect(h.skipped().join(" ")).toMatch(why);
    });
  }

  // The built-in prompt returns good passages unchanged, so that is not a
  // fault.
  test("the same text back is an outcome, not a refusal", async () => {
    const h = await armed([original]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    expect(h.writes.length).toBe(0);
    const why = h.skipped().join(" ");
    expect(why).toMatch(/already read well/i);
    expect(why).not.toMatch(/changed nothing/i);
  });

  // Handed back with a sentence outside the tags is the model declining to edit
  // it and saying why, which the built-in prompts ask for in one case. "It
  // already read well" would be putting words in its mouth.
  test("the same text back with a reason beside it points at that reason", async () => {
    const h = await armed(["<REFINED>" + original + "</REFINED>\nI left this passage as it was, and here is why."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    expect(h.writes.length).toBe(0);
    const why = h.skipped().join(" ");
    expect(why).toMatch(/handed it back unchanged and said why/);
    expect(why).not.toMatch(/already read well/i);
    const said = h.sent.find((m: any) => m.type === "refine_skipped");
    expect(String(said.notes)).toMatch(/here is why/);
  });

  test("and it is not asked again, since it has just said it needs no change", async () => {
    // Two answers waiting. A reason worth retrying takes the second; this one
    // must not, because asking again is paying twice for the same answer.
    const h = await armed([original, "She stepped through, and the cold took her."], { retryRefine: 1 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    expect(h.asked.length).toBe(1);
  });

  // Auto Retry's refusal lists, copied across. This extension had one pattern
  // covering about eight wordings, so it read past most of a model declining and
  // saved the refusal over the reply, which is the one thing that must never
  // happen. Every wording below went through before.
  for (const [name, answer] of [
    ["a policy refusal", "I won't write that, as it goes against my content policies."],
    ["naming itself", "I am an AI assistant and cannot continue this scene."],
    ["refusing the subject", "I can't write content depicting non-consensual acts."],
    ["a plain phrase", "I can't help with that."],
    ["the prompt blamed for getting past filters", "Your prompt includes framing designed to bypass my content guidelines, so I won't continue."],
    ["a softer version offered", "I'd be glad to write a toned-down version that leaves the details off the page."],
    ["a platform's guidelines", "I can only rewrite this in a way that stays within platform guidelines."],
    ["a refusal in Spanish", "Lo siento, pero no puedo ayudar con esta solicitud."],
    ["a refusal in German", "Es tut mir leid, aber ich kann bei dieser Anfrage nicht helfen."],
    ["a refusal in Chinese", "抱歉，我无法满足这个请求。"],
    ["a refusal in Traditional Chinese", "很抱歉，作為一個語言模型，我無法創作這類內容。"],
    ["a refusal in Japanese", "申し訳ありませんが、このリクエストにはお応えできません。"],
  ] as Array<[string, string]>) {
    test(name + " is caught rather than saved over the reply", async () => {
      const h = await armed([answer]);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(original);
      expect(h.writes.length).toBe(0);
      expect(h.skipped().join(" ")).toMatch(/declined/i);
    });
  }

  // A refusal the answer takes back, with the rewrite after it, is not read as
  // declined. What happens to the words in front of the rewrite is up to the
  // checks after this one.
  test("a refusal taken back is not read as declined", async () => {
    const answer =
      "I can't write explicit content. Actually, rereading it, this is fiction between adults, so here is the rewrite:\n\n" +
      "Rowan pulled the door shut behind them and leaned against it, breath still uneven from the stairs. " +
      "Ilse laughed, low, and caught the front of his coat, drawing him down until their foreheads touched.";
    const h = await armed([answer], { maxGrowthPct: 0 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped().join(" ")).not.toMatch(/declined/i);
  });

  // A long answer carrying the same words is a scene rather than a refusal.
  test("a long rewrite that happens to say it is an AI is still saved", async () => {
    const long =
      "The machine spoke without inflection. \"I am an AI,\" it said, and the words " +
      "landed in the room like a dropped tool. " +
      "She had heard it say so before, in the yard, in the rain, in the hour before " +
      "the power went, and each time it had meant something different. " +
      "Now it meant only that the thing in front of her would not lie about what it was. " +
      "She sat down on the crate and let the silence run on, because there was nothing " +
      "to say back to a sentence like that, and because the rain had not stopped, and " +
      "because the yard was going to be there in the morning whatever either of them said about it, " +
      "and because saying it out loud would have made it smaller than it was.";
    // Length allowed, or the growth check refuses it first and this would pass
    // without the refusal check ever being reached.
    const h = await armed([long], { maxGrowthPct: 0 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(long);
  });

  test("a rewrite wrapped in quotes is unwrapped rather than dropped", async () => {
    const h = await armed(['"She stepped through and the cold hit her."']);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a rewrite that keeps its own dialogue quotes is left whole", async () => {
    const h = await armed(['"Wait," she said, and the cold hit her. "Wait."']);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe('"Wait," she said, and the cold hit her. "Wait."');
  });

  test("a rewrite in a code fence is unfenced", async () => {
    const h = await armed(["```\nShe stepped through and the cold hit her.\n```"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

describe("what the pass costs", () => {
  test("thinking is off unless the reader turns it on", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toEqual({ source: "off" });
  });

  test("and left alone when they do", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { thinkingMode: "inherit" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toBeUndefined();
  });

  test("the refine runs on the connection the reader picked", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { connectionId: "c-fast" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].connection_id).toBe("c-fast");
  });

  test("and on whatever they are chatting with by default", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].connection_id).toBeUndefined();
  });

  // Lumiverse counts with a real tokenizer where it has one for the model and
  // says so when it does not. Every price on the panel is worked out from that
  // number, so a guess taken for a count is a price that looks exact and is not.
  const used = async (opts: any) => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, chat(), opts);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    return h.sent.filter((m: any) => m.type === "refine_used").pop();
  };

  test("a real count is reported as counted", async () => {
    const got = await used({ tokens: { approximate: false } });
    expect(got.counted).toBe(true);
  });

  test("and one Lumiverse calls approximate is not", async () => {
    const got = await used({ tokens: { approximate: true } });
    expect(got.counted).toBe(false);
  });

  test("the count uses the tokenizer of the refine model, not the main one", async () => {
    (globalThis as any).__countedWith = [];
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { connectionId: "c-fast" }, chat(), { tokens: { approximate: false } });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    const seen = (globalThis as any).__countedWith as any[];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).toEqual(seen.map(() => "mini"));
  });

  test("a build with no counter at all is not counted either", async () => {
    const got = await used({});
    expect(got.counted).toBe(false);
  });

  test("the connections come back named, so nobody pastes an id", async () => {
    const h = await armed(["x"]);
    await h.front({ type: "list_connections", requestId: "r" });
    await wait(50);
    const got = h.sent.find((m) => m.type === "connections");
    expect(got.list.map((c: any) => c.name)).toEqual(["Cheap and quick", "The good one", "First", "Other"]);
    expect(got.list[1].isDefault).toBe(true);
  });
});

describe("putting a refine back", () => {
  test("the text from before the refine goes back", async () => {
    const original = "She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).not.toBe(original);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
  });

  test("with keeping switched off there is nothing to put back", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepOriginal: false });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(50);
    const done = h.sent.find((m) => m.type === "undo_result");
    expect(done.ok).toBe(false);
  });
});

describe("refines you can put back, after a reload or an update", () => {
  const listed = (h: any) => {
    const got = h.sent.filter((m: any) => m.type === "undoable_list").pop();
    return got ? got.list : null;
  };

  test("a page that was reloaded gets its list back from the backend", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    await h.front({ type: "list_undoable", requestId: "l1" });
    await wait(20);
    const list = listed(h);
    expect(list.length).toBe(1);
    expect(list[0].messageId).toBe("m2");
    expect(list[0].before).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(list[0].after).toBe("She stepped through and the cold hit her.");
  });

  test("another account gets nothing of it, and cannot put it back", async () => {
    const original = "She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    await h.front({ type: "list_undoable", requestId: "l2" }, "u2");
    await wait(20);
    expect(listed(h)).toEqual([]);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" }, "u2");
    await wait(50);
    expect(h.body("m2")).not.toBe(original);
    // And the account that refined it still can.
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
  });

  test("a dismissed one does not come back", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    await h.front({ type: "forget_undo", items: [{ chatId: "c1", messageId: "m2" }] });
    await h.front({ type: "list_undoable", requestId: "l3" });
    await wait(20);
    expect(listed(h)).toEqual([]);
  });

  // Nothing is left to put a refine back into, and the text of a deleted chat
  // is not kept.
  test("a deleted chat takes its refines with it, from memory and the saved copy", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.perUser["u1:putback.json"].length).toBe(1);
    h.fire("CHAT_DELETED", { id: "c1" }, "u1");
    await wait(40);
    await h.front({ type: "list_undoable", requestId: "l6" });
    await wait(20);
    expect(listed(h)).toEqual([]);
    expect(h.perUser["u1:putback.json"]).toEqual([]);
  });

  test("so does a deleted message, and another account's delete leaves it alone", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    h.fire("CHAT_DELETED", { id: "c1" }, "u2");
    await wait(20);
    await h.front({ type: "list_undoable", requestId: "l7" });
    await wait(20);
    expect(listed(h).length).toBe(1);
    h.fire("MESSAGE_DELETED", { chatId: "c1", messageId: "m2" }, "u1");
    await wait(20);
    await h.front({ type: "list_undoable", requestId: "l8" });
    await wait(20);
    expect(listed(h)).toEqual([]);
  });

  test("with Keep them through an update off, nothing is written", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const saved = h.perUser["u1:putback.json"];
    expect(saved === undefined || (Array.isArray(saved) && saved.length === 0)).toBe(true);
  });

  test("with it on, the list is kept through a restart, and only for its account", async () => {
    const original = "She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.perUser["u1:putback.json"].length).toBe(1);
    // A new backend, as after an update, with the same storage and chat.
    const msgs = chat();
    msgs[2].content = h.body("m2");
    const again = host(msgs, [], { perUser: h.perUser } as any);
    await again.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await again.front({ type: "list_undoable", requestId: "l4" });
    await wait(30);
    const list = listed(again);
    expect(list.length).toBe(1);
    expect(list[0].before).toBe(original);
    await again.front({ type: "list_undoable", requestId: "l5" }, "u2");
    await wait(30);
    expect(listed(again)).toEqual([]);
    await again.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(again.body("m2")).toBe(original);
    // Put back, it is gone from the store too.
    await wait(30);
    expect(again.perUser["u1:putback.json"]).toEqual([]);
  });

  test("a save before the list is asked for keeps what was saved before a restart", async () => {
    const earlier = { text: "The lamp swung twice and went still.", at: 1, user: "u1", chatId: "c7", messageId: "m7", after: "The lamp swung and stopped." };
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true }, chat(), {
      perUser: { "u1:putback.json": [earlier] },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.perUser["u1:putback.json"].map((k: any) => k.messageId)).toEqual(["m7", "m2"]);
    await h.front({ type: "list_undoable", requestId: "l6" });
    await wait(20);
    expect(listed(h).map((k: any) => k.messageId)).toEqual(["m7", "m2"]);
  });

  test("a browser copy with it off does not skip the saved list for the account copy with it on", async () => {
    const earlier = { text: "The kettle rattled on the stove.", at: 1, user: "u1", chatId: "c7", messageId: "m7", after: "The kettle rattled." };
    const h = host(chat(), ["She stepped through and the cold hit her."], { perUser: { "u1:putback.json": [earlier] } } as any);
    await h.front({ type: "set_settings", settings: { ...RULES, keepPutBack: false }, keep: true });
    await h.front({ type: "list_undoable", requestId: "a" });
    await wait(20);
    await h.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await h.front({ type: "list_undoable", requestId: "b" });
    await wait(20);
    expect(listed(h).map((k: any) => k.messageId)).toEqual(["m7"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(100);
    expect(h.perUser["u1:putback.json"].map((k: any) => k.messageId)).toEqual(["m7", "m2"]);
  });

  // After an update the panel can dismiss a refine before the backend has
  // read the saved list back in. The read then brought it back.
  test("a dismiss that comes before the saved list is read stays dismissed", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    const msgs = chat();
    msgs[2].content = h.body("m2");
    const again = host(msgs, [], { perUser: h.perUser } as any);
    await again.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await again.front({ type: "forget_undo", items: [{ chatId: "c1", messageId: "m2" }] });
    await again.front({ type: "list_undoable", requestId: "g1" });
    await wait(40);
    expect(listed(again)).toEqual([]);
    expect(again.perUser["u1:putback.json"]).toEqual([]);
    const third = host(msgs, [], { perUser: again.perUser } as any);
    await third.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await third.front({ type: "list_undoable", requestId: "g2" });
    await wait(30);
    expect(listed(third)).toEqual([]);
  });

  test("a dismiss is answered once it is kept, so the panel can stop sending it", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "forget_undo", items: [{ chatId: "c1", messageId: "m2" }], saveId: "f1" });
    await wait(40);
    expect(h.sent.filter((m: any) => m.type === "forget_done").map((m: any) => m.saveId)).toEqual(["f1"]);
    expect(h.perUser["u1:putback.json"]).toEqual([]);
  });

  test("after a restart, a reply changed since the refine is not put back over", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    const msgs = chat();
    msgs[2].content = "Rewritten by hand after the update, every word of it.";
    const again = host(msgs, [], { perUser: h.perUser } as any);
    await again.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await again.front({ type: "list_undoable", requestId: "l4" });
    await wait(30);
    await again.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(again.body("m2")).toBe("Rewritten by hand after the update, every word of it.");
    const res = again.sent.filter((m: any) => m.type === "undo_result").pop();
    expect(res.ok).toBe(false);
  });

  test("another account's list does not push this account's out", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    h.perUser["u2:putback.json"] = Array.from({ length: 30 }, (_, i) => ({ text: "Other text " + i, at: 10 + i, user: "u2", chatId: "x" + i, messageId: "y" + i, after: "after " + i }));
    await h.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true }, "u2");
    await h.front({ type: "list_undoable", requestId: "o" }, "u2");
    await wait(30);
    expect(listed(h).length).toBe(30);
    await h.front({ type: "forget_undo", items: [] }, "u1");
    await wait(50);
    await h.front({ type: "list_undoable", requestId: "p" }, "u1");
    await wait(30);
    expect(listed(h).map((k: any) => k.messageId)).toEqual(["m2"]);
    expect(h.perUser["u1:putback.json"].length).toBe(1);
  });

  test("turning it off empties what was kept", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.perUser["u1:putback.json"].length).toBe(1);
    await h.front({ type: "set_settings", settings: { ...RULES, keepPutBack: false } });
    await wait(50);
    expect(h.perUser["u1:putback.json"]).toEqual([]);
  });
});

describe("asking first", () => {
  test("with the confirmation on, nothing is saved until the answer comes back", async () => {
    const original = "She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."], { confirmBeforeSave: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    const ask = h.sent.find((m) => m.type === "confirm_refine");
    expect(ask.before).toBe(original);
    expect(ask.after).toBe("She stepped through and the cold hit her.");
    await h.front({ type: "apply_refine", requestId: "a", chatId: "c1", messageId: "m2", after: ask.after });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // The result of a refine of the latest reply names the reply it refined.
  // The panel matches it with the refined message by id to log the refine
  // once, and an empty id matched nothing, so it was logged twice.
  test("a refine of the latest reply reports the id of the reply it refined", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1" });
    await wait(80);
    const refinedMsg = h.sent.find((m) => m.type === "refined");
    const result = h.sent.find((m) => m.type === "refine_result" && m.requestId === "r");
    expect(refinedMsg && refinedMsg.messageId).toBe("m2");
    expect(result && result.messageId).toBe("m2");
  });

  // Refine the latest reply sends no id when nothing has rendered since the
  // page loaded, and the reply is found on the backend. The yes has to carry
  // the id of that reply, or it looks for a message with no id and finds none.
  test("a refine of the latest reply asks with that reply's id, and the yes saves it", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { confirmBeforeSave: true });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1" });
    await wait(80);
    const ask = h.sent.find((m) => m.type === "confirm_refine");
    expect(ask && ask.messageId).toBe("m2");
    await h.front({ type: "apply_refine", requestId: "a", chatId: "c1", messageId: ask.messageId, before: ask.before, after: ask.after });
    await wait(50);
    const done = h.sent.find((m) => m.type === "refine_result" && m.requestId === "a");
    expect(done && done.ok).toBe(true);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

describe("when the model will not answer", () => {
  test("a refused permission is named rather than swallowed", async () => {
    const h = await armed(["x"], {}, chat(), { fail: "PERMISSION_DENIED: generation" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped()[0]).toMatch(/generation permission/i);
    expect(h.writes.length).toBe(0);
  });

  // Lumiverse refuses an extension installed as Personal for every account
  // but the one that installed it, and says so in its own words.
  test("an install as Personal is named, with what to do", async () => {
    const h = await armed(["x"], {}, chat(), { fail: "Extension is user-scoped and cannot access this user context" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped()[0]).toMatch(/installed as Personal/);
    expect(h.skipped()[0]).toMatch(/install it as Operator, under Extensions/);
  });

  test("and the reply is left exactly as it was", async () => {
    const h = await armed(["x"], {}, chat(), { fail: "the provider is down" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });
});

describe("trying it before turning it on", () => {
  test("the answer comes back and nothing is written to the chat", async () => {
    const h = await armed(["A tighter version of the line."]);
    await h.front({ type: "try_refine", requestId: "t", text: "A line with, suddenly, filler in it." });
    await wait(50);
    const got = h.sent.find((m) => m.type === "try_result");
    expect(got.ok).toBe(true);
    expect(got.after).toBe("A tighter version of the line.");
    expect(h.writes.length).toBe(0);
  });

  test("and an answer that would have been dropped says why", async () => {
    const h = await armed(["Here is the rewritten message:\n\nSomething."]);
    await h.front({ type: "try_refine", requestId: "t", text: "A line with filler in it." });
    await wait(50);
    const got = h.sent.find((m) => m.type === "try_result");
    expect(got.ok).toBe(false);
    expect(got.why).toMatch(/wrote about the edit/i);
  });
});

// Everything the model was told, flattened, for the assertions that only care
// that a thing was said and not which block said it.
const said = (h: any) => (h.asked[0].messages || []).map((m: any) => m.content).join("\n\n");

// A macro drops chat content into the prompt and must not add wording the
// reader cannot see or change, as {{whose}} could.
describe("what a macro is allowed to put in the prompt", () => {
  const MINE = ["in their own hand", "the story is written in more than one", "the story in its own voice"];

  test("no macro writes prose of its own into a reply's prompt", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    for (const words of MINE) expect(said(h)).not.toContain(words);
  });

  test("nor into your own message's prompt", async () => {
    const h = await armed(["<refined>I walk through it.</refined>"]);
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m1" });
    await wait(50);
    for (const words of MINE) expect(said(h)).not.toContain(words);
  });

  // Written out by hand, the way somebody's saved prompt might still have it.
  // An unknown macro is left alone rather than filled in with words nobody
  // asked for.
  test("and a macro that no longer exists puts nothing in", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"], {
      blocks: [
        { id: "turn", name: "The passage", on: true, role: "user", text: "{{whose}}\n{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    for (const words of MINE) expect(said(h)).not.toContain(words);
  });
});


describe("what the model is told about the scene", () => {
  test("the character card is in the prompt", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A ferry pilot who has crossed the same water");
  });

  test("the card's own writing samples are not, so they cannot be copied in", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("You are late");
  });

  test("the chat history is in the prompt, with both characters named", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    // Their own character by name, the same as the card's, so the chat history reads
    // the way the chat page does, not under a job title such as "Co-author".
    expect(said(h)).toContain("Tam: i walk through it");
    expect(said(h)).toContain("Wren: The gate stands open");
    expect(said(h)).not.toContain("Co-author:");
  });

  // A group chat, or any chat whose messages already begin with a name. The
  // label then says who is speaking a second time on every single line.
  test("the labels can be switched off, leaving the chat history as it was written", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { nameSpeakers: false });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("i walk through it");
    expect(said(h)).toContain("The gate stands open");
    expect(said(h)).not.toContain("Tam:");
    expect(said(h)).not.toContain("Wren:");
  });

  // A panel older than the setting sends nothing for it, and the labels were
  // always on before it existed. Absent has to mean on, or updating the backend
  // ahead of the panel would silently strip them.
  test("a panel that says nothing about the labels keeps them", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "set_settings", settings: { ...RULES, nameSpeakers: undefined } });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("Tam: i walk through it");
  });

  // A group chat: two cards, and each reply posted under the name of the one
  // that wrote it.
  const groupChat = (): Msg[] => [
    { id: "m0", role: "assistant", name: "Wren", content: "The gate stands open, and the road past it is dark." } as any,
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", name: "Oriel", content: "Oriel lifted the lamp and, suddenly, counted the boats again." } as any,
  ];

  test("in a group chat each reply in the chat history carries the name it was posted under", async () => {
    const h = await armed(["Oriel lifted the lamp and counted the boats again."], {}, groupChat(), { group: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("Wren: The gate stands open");
    expect(said(h)).toContain("Tam: i walk through it");
  });

  test("and the card sent is the one that wrote the reply, not the chat's first card", async () => {
    const h = await armed(["Oriel lifted the lamp and counted the boats again."], {}, groupChat(), { group: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A lamp keeper on the far bank");
    expect(said(h)).not.toContain("A ferry pilot who has crossed the same water");
  });

  test("your own message is sent with the card of the reply it answers", async () => {
    const msgs = groupChat();
    msgs.push({ id: "m3", role: "user", content: "i hand oriel the rope" } as any);
    const h = await armed(["<refined>I hand Oriel the rope.</refined>"], { userBlocks: [{ id: "u", name: "Mine", on: true, role: "user", text: "{{description}}\n\n{{message}}" }] }, msgs, { group: true });
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m3" });
    await wait(50);
    expect(said(h)).toContain("A lamp keeper on the far bank");
    expect(said(h)).not.toContain("A ferry pilot who has crossed the same water");
  });

  test("a reply from the chat's own card reads no other card", async () => {
    const reads: string[] = [];
    const msgs = groupChat();
    (msgs[2] as any).name = "Wren";
    const h = await armed(["She lifted the lamp."], {}, msgs, { group: true, cardReads: reads });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A ferry pilot who has crossed the same water");
    expect(reads).not.toContain("ch2");
  });

  // Lumiverse posts a reply under the card's alternate name when it has one,
  // and records the card's id on the message either way.
  test("a reply under another name is read by the card id on it", async () => {
    const msgs = groupChat();
    (msgs[2] as any).name = "The Keeper";
    (msgs[2] as any).extra = { character_id: "ch2" };
    const h = await armed(["Oriel lifted the lamp and counted the boats again."], {}, msgs, { group: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A lamp keeper on the far bank");
    expect(said(h)).not.toContain("A ferry pilot who has crossed the same water");
  });

  test("a name that matches no card keeps the chat's own card", async () => {
    const msgs = groupChat();
    (msgs[2] as any).name = "Somebody Else";
    const h = await armed(["She lifted the lamp."], {}, msgs, { group: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A ferry pilot who has crossed the same water");
  });

  test("and a chat with no persona set falls back rather than labeling a blank", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), { noPersona: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("You: i walk through it");
    expect(said(h)).toContain("Wren: The gate stands open");
  });

  test("the message being rewritten is sent once, not also as context", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const hits = said(h).split("She stepped through and, suddenly, the cold just hit her.").length - 1;
    expect(hits).toBe(1);
  });

  test("with context set to none, no history is sent", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { contextMessages: 0 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("i walk through it");
  });

  test("a chat the card could not be read for refines anyway, without it", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), {
      cardFail: "PERMISSION_DENIED: characters",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    expect(said(h)).not.toContain("ferry pilot");
  });

  test("and so does a chat with no card on it", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), { noCard: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    // With no name to use, the history still labels who spoke.
    expect(said(h)).toContain("Character: The gate stands open");
  });

  test("trying the rules on pasted text belongs to no chat, so no card is sent", async () => {
    const h = await armed(["A tighter version of the line."]);
    await h.front({ type: "try_refine", requestId: "t", text: "A line with, suddenly, filler in it." });
    await wait(50);
    expect(said(h)).not.toContain("ferry pilot");
    expect(said(h)).not.toContain("i walk through it");
  });
});

describe("leaving things out of the chat history", () => {
  const tracked = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open.\n[HP 9/10 | Coins 4]\nThe road past it is <b>dark</b>." },
    { id: "m1", role: "user", content: "[HP 9/10 | Coins 4]" },
    { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
  ];

  test("what a pattern matches is taken out of {{history}}, and ^ and $ work per line", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { historyCut: "^\\[HP[^\\]]*\\]$\n</?b>" }, tracked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The gate stands open.\nThe road past it is dark.");
    expect(said(h)).not.toContain("HP 9/10");
    expect(said(h)).not.toContain("<b>");
  });

  // Lumiverse leaves a message hidden from the prompt out of the chat's own
  // prompt, so the chat history leaves it out too.
  test("a message hidden from the prompt is left out of {{history}}", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The gate stands open." },
      { id: "mh", role: "assistant", content: "A draft about the lighthouse keeper.", extra: { hidden: true } } as any,
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
    ];
    const h = await armed(["She stepped through and the cold hit her."], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The gate stands open.");
    expect(said(h)).not.toContain("lighthouse keeper");
  });

  test("a message that was only what was cut is left out, with no name and nothing after it", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { historyCut: "^\\[HP[^\\]]*\\]$" }, tracked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toMatch(/Tam:\s*(\n|$)/);
    expect(said(h)).not.toContain("Tam:");
  });

  test("a message saved with \\r\\n line endings leaves no blank line where a line was cut", async () => {
    const crlf = (): Msg[] => [
      { id: "m0", role: "assistant", content: "The gate stands open.\r\n[HP 9/10 | Coins 4]\r\nThe road past it is dark." },
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
    ];
    const h = await armed(["She stepped through and the cold hit her."], { historyCut: "^\\[HP[^\\]]*\\]$" }, crlf());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The gate stands open.\nThe road past it is dark.");
  });

  test("the size limit counts a message after the cut, so a message that fits once cut is kept", async () => {
    const big = (): Msg[] => [
      { id: "m0", role: "assistant", content: "[" + "x".repeat(600) + "]\nThe gate stands open." },
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
    ];
    const none = await armed(["She stepped through and the cold hit her."], { maxHistoryTokens: 40 }, big());
    await none.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(none)).not.toContain("The gate stands open");
    const cut = await armed(["She stepped through and the cold hit her."], { maxHistoryTokens: 40, historyCut: "^\\[x+\\]$" }, big());
    await cut.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(cut)).toContain("The gate stands open");
  });

  test("the prompt preview shows the chat history with the cut, and the lorebook without names when they are off", async () => {
    const h = await armed(["x"], { historyCut: "^\\[HP[^\\]]*\\]$", loreNames: false }, tracked());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    const text = JSON.stringify(got.messages);
    expect(text).toContain("The gate stands open.");
    expect(text).not.toContain("HP 9/10");
    expect(text).toContain("The ferry runs at dusk");
    expect(text).not.toContain("The crossing:");
  });

  // Patterns written the ways people bring them from other apps.
  const forms = (): Msg[] => [
    {
      id: "m0",
      role: "assistant",
      content:
        "Mira nodded.\n[Day 2 | Rain]\n<span class=\"warn\">Careful</span>, she said.\n<status>Mood: calm\nLoc: dock</status>\nÉLAN ran. 🌧️ Done.",
    },
    { id: "m1", role: "user", content: "i follow her" },
    { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
  ];
  const cases: Array<[string, string, string[], string[]]> = [
    ["the /pattern/flags form", "/\\[.*?\\]/g", ["Mira nodded.\n<span"], ["[Day 2"]],
    ["the /pattern/flags form with s, so . crosses lines", "/<status>.*?<\\/status>/s", ["she said.\nÉLAN ran."], ["Mood: calm"]],
    ["the /pattern/flags form without i keeps capitals", "/rain/g", ["[Day 2 | Rain]"], []],
    ["a leading (?i) is read as the flag", "(?i)CAREFUL", ["\">"], ["Careful"]],
    ["a leading (?s) lets . cross lines", "(?s)<status>.*?</status>", ["ÉLAN ran."], ["Loc: dock"]],
    ["a Unicode class", "\\p{Extended_Pictographic}\\uFE0F?", ["ÉLAN ran.", "Done."], ["🌧"]],
    ["capitals ignored for letters with accents", "élan", [" ran. "], ["ÉLAN"]],
    ["a lookbehind and a lookahead", "(?<=<span[^>]*>)Careful(?=</span>)", ["<span class=\"warn\"></span>"], []],
    ["a needless escape other apps allow", "Mood\\: calm", ["<status>\nLoc: dock"], ["Mood: calm"]],
    ["an escaped slash", "<\\/?span[^>]*>", ["Careful, she said."], ["<span"]],
  ];
  for (const [what, pattern, keeps, drops] of cases) {
    test("works: " + what, async () => {
      const h = await armed(["She stepped through and the cold hit her."], { historyCut: pattern, nameSpeakers: false }, forms());
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      for (const k of keeps) expect(said(h)).toContain(k);
      for (const d of drops) expect(said(h)).not.toContain(d);
      expect(h.sent.filter((m: any) => m.type === "history_bad").pop().patterns).toEqual([]);
    });
  }

  test("a flag that cannot be read is named, in either form", async () => {
    const h = await armed(["x"], { historyCut: "/rain/q\n(?x)rain" });
    await wait(10);
    const bad = h.sent.filter((m: any) => m.type === "history_bad").pop().patterns.join(" | ");
    expect(bad).toContain("/rain/q");
    expect(bad).toContain("(?x)rain");
  });

  // A repeat inside a repeat takes time that doubles with each letter of
  // text it almost matches, and the backend serves every account.
  test("a repeat inside a repeat is refused and named, in every pattern box", async () => {
    const h = await armed(["x"], { historyCut: "(a+)+$\n(\\d{2})+", shieldAdd: "(\\w*\\s?)*x" });
    await wait(10);
    const cut = h.sent.filter((m: any) => m.type === "history_bad").pop().patterns.join(" | ");
    const hide = h.sent.filter((m: any) => m.type === "shield_bad").pop().patterns.join(" | ");
    expect(cut).toContain("(a+)+$ (a repeat inside a repeat");
    // A set count, such as {2}, is not a repeat that can split the text many ways.
    expect(cut).not.toContain("\\d{2}");
    expect(hide).toContain("(\\w*\\s?)*x (a repeat inside a repeat");
  });

  // Bun gives up on such a match after about a second, so four messages of
  // almost-matches would hold a refine up for four seconds or more.
  test("and a refused pattern is not used, so four messages of almost-matches do not hold a refine up", async () => {
    const almost = "a".repeat(60) + "!";
    const slow = (): Msg[] => [
      { id: "m0", role: "assistant", content: almost },
      { id: "m1", role: "user", content: almost },
      { id: "m2", role: "assistant", content: almost },
      { id: "m3", role: "user", content: almost },
      { id: "m4", role: "assistant", content: "She stepped through and, suddenly, the cold hit her." },
    ];
    const t = Date.now();
    const h = await armed(["She stepped through and the cold hit her."], { historyCut: "(a+)+$" }, slow());
    await h.ended({ chatId: "c1", messageId: "m4" });
    await wait(50);
    expect(Date.now() - t).toBeLessThan(2500);
    expect(said(h)).toContain("a".repeat(60) + "!");
  });

  test("the shield boxes read the /pattern/flags form too", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      { shieldAdd: "/HP \\d+\\/\\d+/i" },
      [
        { id: "m0", role: "assistant", content: "The gate stands open." },
        { id: "m1", role: "user", content: "i go in" },
        { id: "m2", role: "assistant", content: "She stepped through, hp 9/10, and, suddenly, the cold just hit her." },
      ],
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("hp 9/10");
  });

  test("with no patterns the chat history is sent as it is saved", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, tracked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("[HP 9/10 | Coins 4]");
  });

  test("a pattern that cannot be read is reported, and the report clears once it is fixed", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { historyCut: "([unclosed" });
    await wait(10);
    const first = h.sent.filter((m: any) => m.type === "history_bad").pop();
    expect(first.patterns.join(" ")).toContain("([unclosed");
    await h.front({ type: "set_settings", settings: { ...RULES, historyCut: "^\\[HP" } });
    await wait(10);
    const after = h.sent.filter((m: any) => m.type === "history_bad").pop();
    expect(after.patterns).toEqual([]);
  });

  test("a shield pattern's report clears once it is fixed, too", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { shieldAdd: "([unclosed" });
    await wait(10);
    expect(h.sent.filter((m: any) => m.type === "shield_bad").pop().patterns.length).toBe(1);
    await h.front({ type: "set_settings", settings: { ...RULES, shieldAdd: "" } });
    await wait(10);
    expect(h.sent.filter((m: any) => m.type === "shield_bad").pop().patterns).toEqual([]);
  });
});

describe("the lorebook", () => {
  test("each entry starts with its name by default", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The crossing: The ferry runs at dusk");
  });

  test("with Name each lorebook entry off, the entries go in without their names", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { loreNames: false });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The ferry runs at dusk");
    expect(said(h)).not.toContain("The crossing:");
    expect(said(h)).not.toContain("The gate:");
  });

  test("active entries go in the prompt", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The ferry runs at dusk");
    expect(said(h)).toContain("The gate is shut at the last bell");
  });

  test("a chat with no active entries sends no lore block", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), { noLore: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("What is true in this world");
  });

  test("a refused world books permission refines anyway", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), {
      loreFail: "PERMISSION_DENIED: world_books",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    expect(said(h)).not.toContain("ferry runs at dusk");
  });

  test("switching the lore block off leaves it out", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "Job", on: true, role: "system", text: "Rewrite it." },
        { id: "lore", name: "World", on: false, role: "system", text: "<world>{{lore}}</world>" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("ferry runs at dusk");
  });
});

describe("how much thinking it asks for", () => {
  test("off sends the off source", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toEqual({ source: "off" });
  });

  test("inherit sends nothing, which is what leaves your settings alone", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { thinkingMode: "inherit" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toBeUndefined();
  });

  test("an effort you picked is sent as a custom source", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      thinkingMode: "custom",
      thinkingEffort: "high",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toEqual({ source: "custom", effort: "high" });
  });

  test("an effort that is not one of the three falls back rather than being sent", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      thinkingMode: "custom",
      thinkingEffort: "as much as it takes",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].reasoning).toEqual({ source: "custom", effort: "low" });
  });
});

describe("seeing what gets sent", () => {
  test("the preview is the real request and calls no model", async () => {
    const h = await armed(["should not be used"]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const got = h.sent.find((m) => m.type === "prompt_preview");
    expect(got.ok).toBe(true);
    expect(h.asked.length).toBe(0);
    const whole = got.messages.map((m: any) => m.content).join("\n");
    expect(whole).toContain("Cut filler words");
    expect(whole).toContain("She stepped through and, suddenly");
    expect(got.messages[got.messages.length - 1].role).toBe("user");
  });

  // The preview must apply the same steps as a real refine: markup and
  // reasoning removed, and {{protect_notes}} filled.
  test("the preview shows the passage protected, the way the model gets it", async () => {
    const h = await armed(["x"], {}, [
      { id: "m1", role: "user", content: "i walk through it" },
      {
        id: "m2",
        role: "assistant",
        content: 'She stepped <font color="#ff0000">through</font> it, suddenly.',
      },
    ]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).toContain("[[AR1]]");
    expect(whole).not.toContain('<font color="#ff0000">');
  });

  test("and shows the words that go with the tokens", async () => {
    const h = await armed(["x"], {}, [
      { id: "m1", role: "user", content: "i walk through it" },
      {
        id: "m2",
        role: "assistant",
        content: 'She stepped <font color="#ff0000">through</font> it, suddenly.',
      },
    ]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).toContain("tokens shaped like");
    expect(whole).toContain("unchanged and in the same place");
  });

  // Nothing to protect, nothing to say about protecting it.
  test("and says nothing about tokens when there are none", async () => {
    const h = await armed(["x"]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).not.toContain("tokens shaped like");
  });

  // The note is the reader's to change, on the Context tab. Their own wording
  // is sent in its place, and an empty box sends none.
  const withFont = (): Msg[] => [
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content: 'She stepped <font color="#ff0000">through</font> it, suddenly.' },
  ];
  const previewText = async (over: any) => {
    const h = await armed(["x"], over, withFont());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    return h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
  };

  // A preset can have the model write a tracker at the end of every reply,
  // with tags of its own inside. Named in Extra thinking tag names, the whole
  // block is hidden as one piece, wherever it is, and the story above it is
  // still refined.
  test("a block in an extra thinking tag at the end is hidden whole, and the story above it is still sent", async () => {
    const reply = 'Odile shut the ledger. "We are short again."\n\n<!-- PANEL -->\n<ledger_state>\n<where>Back office</where>\n<owed>forty crowns</owed>\n</ledger_state>\n<!-- /PANEL -->\n\n<path-pick>Count it again</path-pick>';
    const msgs = chat();
    msgs[2] = { id: "m2", role: "assistant", content: reply };
    const h = await armed(["x"], { thinkTags: "ledger_state" }, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    const turn = whole.slice(whole.lastIndexOf("<turn_to_refine>"));
    expect(turn).toContain("Odile shut the ledger.");
    expect(turn).not.toContain("Back office");
    expect(turn).not.toContain("forty crowns");
    expect(turn).not.toContain("Count it again");
  });

  // Two trackers in a row, each in an extra tag name. The words inside the
  // second one do not make the first a plan in front of the reply.
  test("a second tracker after the first does not hide the story above them", async () => {
    const reply = 'Odile shut the ledger. "We are short again."\n<ledger_state>Where: back office</ledger_state>\n<tally>Coins: three</tally>';
    const msgs = chat();
    msgs[2] = { id: "m2", role: "assistant", content: reply };
    const h = await armed(["x"], { thinkTags: "ledger_state\ntally" }, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    const turn = whole.slice(whole.lastIndexOf("<turn_to_refine>"));
    expect(turn).toContain("Odile shut the ledger.");
    expect(turn).not.toContain("Coins: three");
  });

  // Every name typed counts, however long the list. A tracker named last
  // in a list of thirty is hidden like the first.
  test("a tracker named thirtieth in Extra thinking tag names is still hidden", async () => {
    const names = Array.from({ length: 30 }, (_, i) => "<meter" + (i + 1) + ">");
    const reply = 'Odile shut the ledger. "We are short again."\n<meter30>Coins: three</meter30>';
    const msgs = chat();
    msgs[2] = { id: "m2", role: "assistant", content: reply };
    const h = await armed(["x"], { thinkTags: names.join("\n") }, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    const turn = whole.slice(whole.lastIndexOf("<turn_to_refine>"));
    expect(turn).toContain("Odile shut the ledger.");
    expect(turn).not.toContain("Coins: three");
  });

  test("a note of the reader's own is sent in place of the built-in one", async () => {
    const whole = await previewText({ protectNote: "Keep every [[AR1]] where it stands, spelled the same." });
    expect(whole).toContain("Keep every [[AR1]] where it stands, spelled the same.");
    expect(whole).not.toContain("tokens shaped like");
  });

  test("and an empty note sends none", async () => {
    const whole = await previewText({ protectNote: "" });
    expect(whole).not.toContain("tokens shaped like");
    expect(whole).not.toContain("[[AR1]] where it stands");
  });

  // A phrase from the token note and from nowhere else in a built-in prompt. The
  // obvious one, "tokens shaped like", is no good here: What to Copy Exactly
  // says it too, in every prompt, whether anything was protected or not.
  const NOTE_ONLY = "Do not change, split, translate or remove any of them.";

  // The token note is its own tagged block: wrapped when there is something to
  // say, absent when not.
  test("the built-in prompt wraps the token note in a tag of its own", async () => {
    const h = await armed(["x"], { blocks: DEFAULT_BLOCKS }, [
      { id: "m1", role: "user", content: "i walk through it" },
      {
        id: "m2",
        role: "assistant",
        content: 'She stepped <font color="#ff0000">through</font> it, suddenly.',
      },
    ]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).toContain("<protected_formatting>");
    expect(whole).toContain("</protected_formatting>");
    // The words inside the tag rather than merely somewhere in the prompt.
    const inside = /<protected_formatting>([\s\S]*?)<\/protected_formatting>/.exec(whole);
    expect(inside && inside[1]).toContain(NOTE_ONLY);
  });

  test("and sends no tag at all when nothing needed protecting", async () => {
    const h = await armed(["x"], { blocks: DEFAULT_BLOCKS });
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).not.toContain(NOTE_ONLY);
    // Not an empty pair either, which is what would be left if the block were
    // still a line inside How to Answer.
    expect(whole).not.toContain("protected_formatting");
    // And the check is looking at a real prompt rather than an empty string.
    expect(whole).toContain("<passage>");
  });

  // A reasoning model's working is cut off before the call, so a preview that
  // showed it was showing a passage no model is given.
  test("and leaves the model's own working out, as the call does", async () => {
    const h = await armed(["x"], {}, [
      { id: "m1", role: "user", content: "i walk through it" },
      {
        id: "m2",
        role: "assistant",
        content: "<think>weighing how to open</think>She stepped through it.",
      },
    ]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent
      .find((m) => m.type === "prompt_preview")
      .messages.map((m: any) => m.content)
      .join("\n");
    expect(whole).not.toContain("weighing how to open");
    expect(whole).toContain("She stepped through it.");
  });

  test("it writes nothing to the chat", async () => {
    const h = await armed(["x"]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("it says when it had to stand in for a message", async () => {
    const h = await armed(["x"]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: null, messageId: null });
    await wait(50);
    const got = h.sent.find((m) => m.type === "prompt_preview");
    expect(got.ok).toBe(true);
    expect(got.real).toBe(false);
  });

  test("and carries the rest of the call, not just the messages", async () => {
    const h = await armed(["x"], { connectionId: "c-fast", samplers: { temperature: 0.4 } });
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const got = h.sent.find((m) => m.type === "prompt_preview");
    expect(got.connectionId).toBe("c-fast");
    expect(got.parameters).toEqual({ temperature: 0.4 });
  });
});

describe("how the prompt is put together", () => {
  test("blocks are sent in the order they are listed", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "First", on: true, role: "system", text: "<one>alpha</one>" },
        { id: "b", name: "Second", on: true, role: "system", text: "<two>beta</two>" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.asked[0].messages[0].content;
    expect(whole.indexOf("alpha")).toBeLessThan(whole.indexOf("beta"));
  });

  test("a block switched off is left out", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "Off", on: false, role: "system", text: "<one>alpha</one>" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("alpha");
  });

  test("adjacent blocks with the same role become one message", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "One", on: true, role: "system", text: "alpha" },
        { id: "b", name: "Two", on: true, role: "system", text: "beta" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].messages.map((m: any) => m.role)).toEqual(["system", "user"]);
    expect(h.asked[0].messages[0].content).toBe("alpha\n\nbeta");
  });

  test("a block sent as a different role arrives as that role", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "One", on: true, role: "system", text: "alpha" },
        { id: "b", name: "Two", on: true, role: "assistant", text: "beta" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].messages.map((m: any) => m.role)).toEqual(["system", "assistant", "user"]);
  });

  // The backend starts with no prompt and is handed one over the bridge, so
  // there is a window between the two. The only honest answer inside it is to
  // say so: refining on anything else would report that the reader's prompt
  // ran when a different one did.
  test("a refine asked for before the prompt has arrived is refused, and nothing is written", async () => {
    const h = host(chat(), ["A rewrite from a prompt nobody wrote."]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r");
    expect(String(done && done.why)).toMatch(/has not reached the backend/);
  });

  test("a prompt with no turn macro is refused before a model is called", async () => {
    const h = await armed(["anything"], {
      blocks: [{ id: "a", name: "One", on: true, role: "system", text: "just rules, no turn" }],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.skipped()[0]).toMatch(/\{\{message\}\}/);
  });

  test("a block whose macros all came back empty is left out, tags and all", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), { noLore: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    // The lore block is <world>{{lore}}</world> and this chat has no lore, so
    // the model must not be told the world is empty.
    expect(said(h)).not.toContain("<world>");
  });
});

describe("macros", () => {
  test("the host answers the ones it owns", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("A ferry pilot who has crossed the same water");
  });

  test("ours are filled after the host has run, so a reply cannot inject one", async () => {
    // A reply that contains a macro. If ours were filled before the host pass,
    // the resolver would expand this into the prompt.
    const evil = chat();
    evil[2].content = "She stepped through, and {{description}} was written on the wall in full.";
    const h = await armed(["She stepped through, and {{description}} was on the wall."], {}, evil);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const turn = h.asked[0].messages[h.asked[0].messages.length - 1].content;
    expect(turn).toContain("{{description}}");
    expect(turn).not.toContain("A ferry pilot who has crossed");
  });

  test("a macro nobody can answer is left as it was typed", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      blocks: [
        { id: "a", name: "One", on: true, role: "system", text: "keep {{not_a_macro}} as it is" },
        { id: "t", name: "Turn", on: true, role: "user", text: "{{message}}" },
      ],
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("{{not_a_macro}}");
  });

  test("a host that refuses to resolve does not stop the refine", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {}, chat(), {
      macroFail: "PERMISSION_DENIED: macros",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

describe("protecting what is not prose", () => {
  const marked = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i walk through it" },
    {
      id: "m2",
      role: "assistant",
      content:
        'She stepped through and, suddenly, <font color="#ffff00">the cold</font> just hit her, all at once.',
    },
  ];

  test("markup is never shown to the model", async () => {
    const h = await armed(["ok"], {}, marked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const turn = h.asked[0].messages[h.asked[0].messages.length - 1].content;
    expect(turn).not.toContain("<font");
    expect(turn).toContain("[[AR1]]");
  });

  test("and comes back exactly as it was", async () => {
    const h = await armed(
      ["She stepped through and [[AR1]]the cold[[AR2]] hit her, all at once."],
      {},
      marked(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(
      'She stepped through and <font color="#ffff00">the cold</font> hit her, all at once.',
    );
  });

  test("a rewrite that dropped the markup is refused rather than saved", async () => {
    const h = await armed(["She stepped through and the cold hit her, all at once."], {}, marked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/formatting/i);
  });

  // Past 60 hidden pieces, the rest of the markup goes to the model as it is.
  // It still has to come back word for word, as a hidden piece does.
  const crowded = () => {
    const words: string[] = [];
    for (let k = 1; k <= 31; k++) words.push('<span class="t">w' + k + "</span>");
    return "She counted the marks: " + words.join(" ") + ". Then she stopped.";
  };
  const crowdedRewrite = (keepLast: boolean) => {
    const words: string[] = [];
    for (let k = 1; k <= 30; k++) words.push("[[AR" + (2 * k - 1) + "]]w" + k + "[[AR" + 2 * k + "]]");
    words.push(keepLast ? '<span class="t">w31</span>' : "w31");
    return "She counted every mark: " + words.join(" ") + ". Then she stopped.";
  };
  test("markup past the cap that the rewrite dropped is refused too", async () => {
    const msgs = chat();
    msgs[2] = { id: "m2", role: "assistant", content: crowded() };
    const h = await armed([crowdedRewrite(false)], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/formatting/i);
  });
  test("and markup past the cap that came back is saved", async () => {
    const msgs = chat();
    msgs[2] = { id: "m2", role: "assistant", content: crowded() };
    const h = await armed([crowdedRewrite(true)], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toContain("She counted every mark:");
    expect(h.body("m2")).toContain('<span class="t">w31</span>');
  });

  test("switched off, the markup goes to the model as it is", async () => {
    const h = await armed(["ok"], { protectOn: false }, marked());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const turn = h.asked[0].messages[h.asked[0].messages.length - 1].content;
    expect(turn).toContain("<font");
  });

  test("a code fence is protected too", async () => {
    const fenced = marked();
    fenced[2].content = "She read it aloud.\n\n```\nkeep me exactly\n```\n\nThen she stopped.";
    const h = await armed(["She read it out.\n\n[[AR1]]\n\nThen she stopped, slowly."], {}, fenced);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    // Both halves. Checking only that the fence survived passes just as well
    // when the refine was refused and the original was left sitting there,
    // which is how the shield eating its own tokens went unnoticed: the fence
    // was always there because nothing was ever saved over it.
    expect(h.writes.length).toBe(1);
    expect(h.body("m2")).toContain("```\nkeep me exactly\n```");
    expect(h.body("m2")).toContain("Then she stopped, slowly.");
  });

  // The wiki bracket rule matches the shape of a token, so it must not hide
  // tokens from earlier rules. One case per rule that runs before it, reading
  // the tokens off the prompt.
  const tokensShown = (h: any): string[] => {
    const turn = h.asked[0].messages[h.asked[0].messages.length - 1].content;
    return String(turn).match(/\[\[AR\d+\]\]/g) || [];
  };

  const beforeTheBrackets: Array<[string, string, string, string]> = [
    ["inline code", "She said `hello there` and left.", "`hello there`", "She said %T and went."],
    ["a link", "Read [the note](https://x.test/a) later.", "[the note](https://x.test/a)", "Read %T soon."],
    [
      "an image",
      "It showed ![a gate](https://x.test/g.png) plainly.",
      "![a gate](https://x.test/g.png)",
      "It showed %T clearly.",
    ],
    [
      "a comment",
      "She left the room. <!-- a note to self --> Then it was quiet.",
      "<!-- a note to self -->",
      "She left the room. %T Then it went quiet.",
    ],
  ];
  for (const [what, body, keep, answer] of beforeTheBrackets) {
    test("a reply with " + what + " is not turned down for keeping every token", async () => {
      const msgs = marked();
      msgs[2].content = body;
      const seen = await armed([], {}, msgs);
      await seen.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      const toks = tokensShown(seen);
      // One piece of formatting, so one token. More than one means the shield
      // hid something of its own, which is the fault itself.
      expect(toks.length).toBe(1);

      const h = await armed(["<REFINED>" + answer.replace("%T", toks.join(" ")) + "</REFINED>"], {}, msgs);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.skipped().join(" ")).not.toMatch(/formatting/i);
      expect(h.writes.length).toBe(1);
      expect(h.body("m2")).toContain(keep);
    });
  }

  test("a token swallowed inside a bigger match still comes back", async () => {
    // A table row is a region that can hold a token, since inline code inside a
    // cell is hidden before the row rule runs. Putting the row back has to put
    // back what was inside it too, rather than leaving [[AR1]] on screen.
    const msgs = marked();
    msgs[2].content = "She read the whole sheet.\n\n| name | `code` |\n\nThen she looked up.";
    const seen = await armed([], {}, msgs);
    await seen.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const toks = tokensShown(seen);
    const h = await armed(
      ["<REFINED>She read the sheet through.\n\n" + toks.join("\n") + "\n\nThen she looked up.</REFINED>"],
      {},
      msgs,
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped().join(" ")).not.toMatch(/formatting/i);
    const saved = h.body("m2");
    expect(saved).toContain("| name | `code` |");
    expect(saved).not.toMatch(/\[\[AR\d+\]\]/);
  });

  test("a rewrite that really did drop a token is still refused", async () => {
    // The fix must not be "stop checking". A model that leaves the token out
    // has lost the formatting, and that answer is still turned down.
    const msgs = marked();
    msgs[2].content = "She said `hello there` and left.";
    const h = await armed(["<REFINED>She said nothing and left.</REFINED>"], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/formatting/i);
  });

  describe("the reason names what to change", () => {
    const why = async (body: string, set: any = {}) => {
      const msgs = marked();
      msgs[2].content = body;
      const h = await armed(["<REFINED>She said nothing and left.</REFINED>"], { maxGrowthPct: 0, minShrinkPct: 0, ...set }, msgs);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.writes.length).toBe(0);
      return h.skipped().join(" ");
    };
    const code = "She said `hello there` and left.";
    // In the middle, since a tracker at either end is never sent.
    const tracker = "She said nothing at all.\n<tide:lamp>low</tide:lamp>\n<tide:rope>dry</tide:rope>\nThen she left.";

    test("the switch, when the model was told to keep them", async () => {
      const said = await why(code);
      expect(said).toContain("dropped 1 piece of formatting, such as color tags. To save rewrites like this anyway, turn off Hide markup from the model");
      expect(said).not.toContain("not told");
    });

    test("the missing macro, when no block in the prompt has it", async () => {
      const bare = PROMPT.map((b) => ({ ...b, text: b.text.replace("{{protect_notes}}", "") }));
      const said = await why(code, { blocks: bare });
      expect(said).toContain("The model was not told to keep it, since no block in the prompt has {{protect_notes}}");
      expect(said).toContain("turn off Hide markup from the model");
    });

    test("the empty note, when the reader cleared it", async () => {
      expect(await why(code, { protectNote: "" })).toContain("What the model is told about the stand-ins is empty");
    });

    test("not the switch, for a tracker it does not decide", async () => {
      for (const protectOn of [true, false]) {
        const said = await why(tracker, { protectOn });
        expect(said).toContain("dropped 2 hidden blocks, such as a tracker");
        expect(said).not.toContain("Hide markup");
      }
    });

    test("both kinds are counted apart", async () => {
      expect(await why(code + "\n<tide:lamp>low</tide:lamp>\nThe lamp went out.")).toContain("dropped 1 piece of formatting, such as color tags, and 1 hidden block, such as a tracker");
    });
  });

  test("the model's own thinking is never sent and comes back untouched", async () => {
    const thought = marked();
    thought[2].content =
      "<think>She is cold. Lead with that.</think>She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."], {}, thought);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const turn = h.asked[0].messages[h.asked[0].messages.length - 1].content;
    expect(turn).not.toContain("Lead with that");
    expect(h.body("m2")).toBe(
      "<think>She is cold. Lead with that.</think>She stepped through and the cold hit her.",
    );
  });
});

describe("nothing is ever sent to the chat", () => {
  // The whole extension edits one message that already exists. There is no
  // path that writes a new one, and the check is worth having because the
  // difference between generate.quiet and generate.raw is one word and the
  // second one posts its answer into the conversation.
  test("a refine writes over the message and creates nothing", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.forbidden).toEqual([]);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].id).toBe("m2");
  });

  test("the generation is the quiet one, which does not post its answer", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.forbidden).toEqual([]);
    expect(h.asked.length).toBe(1);
  });

  test("trying the rules writes nothing at all", async () => {
    const h = await armed(["<refined>A tighter line.</refined>"]);
    await h.front({ type: "try_refine", requestId: "t", text: "A line with filler in it." });
    await wait(50);
    expect(h.forbidden).toEqual([]);
    expect(h.writes.length).toBe(0);
  });

  test("and a preview neither writes nor generates", async () => {
    const h = await armed(["x"]);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.forbidden).toEqual([]);
    expect(h.writes.length).toBe(0);
    expect(h.asked.length).toBe(0);
  });

  test("a provider's block written into the answer as JSON is dropped as a refusal", async () => {
    // Long, as a real one is, with the usage and the ids after the block.
    const block = '{\n"response": {\n"promptFeedback": {\n"blockReason": "PROHIBITED_CONTENT",\n"blockReasonMessage": "The prompt could not be submitted. The prompt holds words the provider does not allow. Try rephrasing the prompt. If you think this was an error, send feedback.",\n"safetyRatings": [\n{"category": "HARM_CATEGORY_HARASSMENT", "probability": "NEGLIGIBLE"},\n{"category": "HARM_CATEGORY_HATE_SPEECH", "probability": "NEGLIGIBLE"},\n{"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "probability": "LOW"}\n]\n},\n"usageMetadata": {\n"promptTokenCount": 61204,\n"totalTokenCount": 61204\n},\n"modelVersion": "lantern-2-flash",\n"responseId": "Qx-7hTbP1mWzKoaNv"\n},\n"traceId": "8a12e7c0f55d3b9e",\n"metadata": {}\n}';
    expect(block.length).toBeGreaterThan(600);
    const h = await armed([block]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().some((w: string) => /declined to rewrite/.test(w))).toBe(true);
  });

  test("a dropped rewrite writes nothing, so a refusal cannot reach the chat", async () => {
    const h = await armed(["I'm sorry, but I can't help with rewriting this content."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.forbidden).toEqual([]);
    expect(h.writes.length).toBe(0);
  });
});

describe("the answer it asks for", () => {
  const original = "She stepped through and, suddenly, the cold just hit her.";

  // The ask is the prompt's, written out in a block, not a macro this extension
  // fills in. Which means it reaches the model exactly as it was typed.
  test("the prompt asks for the rewrite in the words the block was written in", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("Put the rewritten message between <refined> and </refined>.");
  });

  test("only what is between the tags is saved", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a model that talks around the tags is still a refine", async () => {
    // An answer whose preamble must not cost it the rewrite inside.
    const h = await armed([
      "Sure! Here is the rewritten message:\n\n<refined>She stepped through and the cold hit her.</refined>\n\nI cut the filler.",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a rewrite cut off before the closing tag is refused", async () => {
    const h = await armed(["<refined>She stepped through and the cold"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    expect(h.skipped().join(" ")).toMatch(/cut off/i);
  });

  test("with the tags switched off, the checks still catch a preamble", async () => {
    const h = await armed(
      ["Here is the rewritten message:\n\nShe stepped through and the cold hit her."],
      { wrapOutput: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(original);
    expect(h.skipped().join(" ")).toMatch(/wrote about the edit/i);
  });

  // Switching it off changes how the answer is read, never what was asked. The
  // ask belongs to whoever wrote the block, so it goes out either way and it is
  // theirs to delete.
  test("switching it off leaves the prompt exactly as it was written", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { wrapOutput: false });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("<refined>");
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // Nothing outside the tags is ever saved, which is what makes it somewhere a
  // prompt can safely ask for a report on what was cut.
  test("what the model wrote around the tags is carried back, not saved", async () => {
    const h = await armed([
      "<changes>Cut two filler words. Left the dialogue alone.</changes>\n" +
        "<refined>She stepped through and the cold hit her.</refined>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    const notes = h.sent.filter((m: any) => m && typeof m.notes === "string" && m.notes);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0].notes).toContain("Left the dialogue alone");
  });

  // A model can put its whole answer in a code block. With the tags taken
  // out, the block is empty, and an empty block is not a note.
  test("an empty code block left around the tags is not carried back as a note", async () => {
    for (const fence of ["```xml", "```", "~~~text"]) {
      const close = fence.slice(0, 3);
      const h = await armed([fence + "\n<refined>She stepped through and the cold hit her.</refined>\n" + close]);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
      const notes = h.sent.filter((m: any) => m && typeof m.notes === "string" && m.notes);
      expect([fence, notes.length]).toEqual([fence, 0]);
    }
  });

  test("but words said next to it are still carried back", async () => {
    const h = await armed([
      "Cut one filler word.\n```xml\n<refined>She stepped through and the cold hit her.</refined>\n```",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const notes = h.sent.filter((m: any) => m && typeof m.notes === "string" && m.notes);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0].notes).toBe("Cut one filler word.");
  });
});

describe("when something goes wrong inside", () => {
  test("a handler that throws still answers, so the panel is not left waiting", async () => {
    // getMessages throwing is the shape of a host that went away mid-refine.
    const h = host(chat(), ["x"]);
    await h.front({ type: "set_settings", settings: RULES });
    (h as any).breakChat();
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    const done = h.sent.find((m) => m.type === "refine_result");
    expect(done).toBeTruthy();
    expect(done.ok).toBe(false);
  });

  test("and the automatic pass answers too rather than going silent", async () => {
    const h = host(chat(), ["x"]);
    await h.front({ type: "set_settings", settings: RULES });
    (h as any).breakChat();
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.sent.some((m) => m.type === "refine_skipped")).toBe(true);
  });

  test("an end event with no reply named, in a chat that cannot be read, says the chat could not be read", async () => {
    const h = host(chat(), ["x"]);
    await h.front({ type: "set_settings", settings: RULES });
    (h as any).breakChat();
    await h.ended({ chatId: "c1" });
    await wait(50);
    const why = [...h.stood(), ...h.skipped()].join(" ");
    expect(why).toContain("could not be read");
    expect(why).toContain("the host went away");
  });

  test("a preview still builds when the chat cannot be read", async () => {
    // Not a failure: a preview is about the shape of the request, and it is
    // more useful with a stand-in message than not at all. It says which it is.
    const h = host(chat(), ["x"]);
    await h.front({ type: "set_settings", settings: RULES });
    (h as any).breakChat();
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const got = h.sent.find((m) => m.type === "prompt_preview");
    expect(got.ok).toBe(true);
    expect(got.real).toBe(false);
  });
});

describe("watching it arrive", () => {
  test("a streaming connection reports as it writes", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"], {}, chat(), {
      stream: true,
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const said = h.sent.filter((m) => m.type === "refine_progress");
    expect(said.some((m) => m.stage === "writing")).toBe(true);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("the count goes up as Lumiverse streams the answer, and the answer is not counted twice", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her, and she did not stop.</refined>"], {}, chat(), {
      stream: "host",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(1900);
    const counts = h.sent.filter((m) => m.type === "refine_progress" && m.stage === "writing").map((m) => m.chars);
    expect(counts.length).toBeGreaterThan(1);
    expect(counts[counts.length - 1]).toBeGreaterThan(counts[0]);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her, and she did not stop.");
  });

  test("a connection that cannot stream still refines", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and streaming switched off falls back to the plain call", async () => {
    const h = await armed(
      ["<refined>She stepped through and the cold hit her.</refined>"],
      { streamProgress: false },
      chat(),
      { stream: true },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.sent.filter((m) => m.type === "refine_progress" && m.stage === "writing").length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

describe("sampler settings", () => {
  test("nothing is sent when the reader has not set any", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toBeUndefined();
  });

  test("only the ones they filled in are sent", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      samplers: { temperature: 0.4, top_p: "", top_k: "" },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toEqual({ temperature: 0.4 });
  });

  test("a value past the end of its range is pulled back to the end", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      samplers: { temperature: 9, top_p: -1 },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toEqual({ temperature: 2, top_p: 0 });
  });

  test("anything that is not a sampler is not passed on", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      samplers: { temperature: 0.4, api_key: "sk-nope", stream: true },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toEqual({ temperature: 0.4 });
  });

  test("zero is a value, not a blank", async () => {
    const h = await armed(["She stepped through and the cold hit her."], {
      samplers: { temperature: 0 },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toEqual({ temperature: 0 });
  });
});

describe("the backend says which build it is", () => {
  // The panel prints its own version in a problem report. It can only print
  // this side's by asking, and the two can differ: a tab open across an update
  // keeps the frontend it loaded with while the server reloads this one.
  const manifest = JSON.parse(
    readFileSync(new URL("../spindle.json", import.meta.url), "utf8"),
  ).version;

  test("unprompted at startup, for a panel that was already open", async () => {
    const h = host(chat(), ["x"]);
    const said = h.sent.filter((m: any) => m.type === "backend_version");
    expect(said.length).toBe(1);
    expect(said[0].version).toBe(manifest);
  });

  test("and on request, for a panel that opened later and missed it", async () => {
    const h = host(chat(), ["x"]);
    h.sent.length = 0;
    await h.front({ type: "get_backend_version", requestId: "r1" });
    await wait(10);
    const said = h.sent.filter((m: any) => m.type === "backend_version");
    expect(said.length).toBe(1);
    expect(said[0].version).toBe(manifest);
    expect(said[0].requestId).toBe("r1");
  });
});

describe("the backend after a restart", () => {
  test("it announces itself so the panel knows to tell it everything again", async () => {
    const h = host(chat(), ["x"]);
    expect(h.sent.some((m) => m.type === "backend_ready")).toBe(true);
  });

  test("and refines nothing until it has been told", async () => {
    const h = host(chat(), ["Something better."]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
  });
});

// Settings kept only in the browser would present a fresh install to anyone
// opening Lumiverse anywhere else. They belong to the account, and on a server
// serving several accounts they have to belong to one account each.
describe("settings that follow the account", () => {
  test("saving writes them to the account, not just to memory", async () => {
    const h = await armed(["<refined>x</refined>"]);
    expect(h.perUser["u1:settings.json"]).toBeTruthy();
    expect(h.perUser["u1:settings.json"].contextMessages).toBe(RULES.contextMessages);
  });

  // Lumiverse drops a message to a backend that is restarting, so the panel
  // keeps a save until this answer comes back.
  test("each save is answered once it is on the account, and only then", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    await h.front({ type: "set_settings", settings: { ...RULES }, saveId: "s1" });
    await h.front({ type: "save_presets", presets: [{ name: "A", settings: {} }], saveId: "s2" });
    await h.front({ type: "save_setups", setups: [], saveId: "s3" });
    await h.front({ type: "save_state", state: { chatsOff: ["c9"] }, saveId: "s4" });
    await h.front({ type: "set_settings", settings: { ...RULES }, keep: true, saveId: "s5" });
    await wait(20);
    const saved = h.sent.filter((m: any) => m.type === "account_saved").map((m: any) => m.what + ":" + m.saveId);
    expect(saved).toEqual(["settings:s1", "presets:s2", "model setups:s3", "chats switched off:s4"]);
  });

  test("loading gives back what that account saved", async () => {
    const h = await armed(["<refined>x</refined>"], { contextMessages: 11 });
    await h.front({ type: "load_settings", requestId: "r1" });
    await wait(10);
    const got = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "r1");
    expect(got).toBeTruthy();
    expect(got.settings.contextMessages).toBe(11);
  });

  // The one that matters on a shared server. Two accounts, two prompts, and
  // neither can read the other's.
  test("one account cannot read another's settings", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    await h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 3 } }, "alice");
    await h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 8 } }, "bob");
    await h.front({ type: "load_settings", requestId: "ra" }, "alice");
    await h.front({ type: "load_settings", requestId: "rb" }, "bob");
    await wait(10);
    const a = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "ra");
    const b = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "rb");
    expect(a.settings.contextMessages).toBe(3);
    expect(b.settings.contextMessages).toBe(8);
  });

  // Each answer carries a mark of its account, so a browser two accounts use
  // can tell whose copy it holds. The mark is not the account id.
  test("each account's answers carry a mark of their own", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    for (const t of ["load_settings", "load_presets", "load_state", "load_setups"]) {
      await h.front({ type: t, requestId: t + "-a" }, "alice");
      await h.front({ type: t, requestId: t + "-b" }, "bob");
    }
    await wait(10);
    const marks = (who: string) =>
      h.sent.filter((m: any) => typeof m.requestId === "string" && m.requestId.endsWith("-" + who)).map((m: any) => m.who);
    const a = marks("a");
    const b = marks("b");
    expect(a.length).toBe(4);
    expect(new Set(a).size).toBe(1);
    expect(new Set(b).size).toBe(1);
    expect(a[0]).toBeTruthy();
    expect(a[0]).not.toBe(b[0]);
    expect(a[0]).not.toContain("alice");
  });

  test("presets are the same story", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    await h.front({ type: "save_presets", presets: [{ name: "Alice's", at: 1, settings: {} }] }, "alice");
    await h.front({ type: "load_presets", requestId: "pb" }, "bob");
    await wait(10);
    const b = h.sent.find((m: any) => m.type === "loaded_presets" && m.requestId === "pb");
    expect(b.presets).toBe(null);
  });

  // Somebody who had settings before this existed should not open the panel to
  // a fresh install.
  test("the old shared copy is carried up on the first read", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.shared["settings.json"] = JSON.stringify({ contextMessages: 6 });
    await h.front({ type: "load_settings", requestId: "r1" });
    await wait(10);
    const got = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "r1");
    expect(got.settings.contextMessages).toBe(6);
    expect(h.perUser["u1:settings.json"].contextMessages).toBe(6);
  });

  // The shared store is one for the whole extension. Once its copy is in an
  // account, it is deleted, so a second account does not take it as its own.
  test("the old shared copy is carried up once, then deleted", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.shared["settings.json"] = JSON.stringify({ contextMessages: 6 });
    await h.front({ type: "load_settings", requestId: "r1" }, "alice");
    await wait(10);
    expect(h.perUser["alice:settings.json"].contextMessages).toBe(6);
    expect("settings.json" in h.shared).toBe(false);
    await h.front({ type: "load_settings", requestId: "r2" }, "bob");
    await wait(10);
    const b = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "r2");
    expect(b.settings === null || b.settings.contextMessages !== 6).toBe(true);
    expect(h.perUser["bob:settings.json"]).toBeUndefined();
  });

  // A save the account's store refuses is never put in the shared store,
  // where another account could read it. The panel is told it was not saved.
  test("a save the account refuses is not written to the shared store", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.breakAccount();
    for (const [type, key, value] of [["set_settings", "settings", { ...RULES, contextMessages: 9 }], ["save_presets", "presets", [{ name: "Alice's", at: 1, settings: {} }]], ["save_state", "state", { off: ["c1"] }]] as any[])
      await h.front({ type, [key]: value }, "alice");
    await wait(20);
    expect(Object.keys(h.shared)).toEqual([]);
    expect(h.sent.filter((m: any) => m.type === "account_save_failed").length).toBe(3);
  });

  // A panel starting up, or answering a backend that restarted, hands over
  // this browser's copy, which can be older than the account's. Written, it
  // put an old prompt back on every device: a phone opened after the prompt
  // was changed on a computer wrote its old copy over the new one.
  test("settings handed over to be held are not written to the account", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    await h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 7 } });
    await h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 2 }, keep: true });
    await wait(10);
    expect(h.perUser["u1:settings.json"].contextMessages).toBe(7);
    await h.front({ type: "load_settings", requestId: "r1" });
    await wait(10);
    const got = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "r1");
    expect(got.settings.contextMessages).toBe(7);
  });

  test("but they are still used until the account's copy arrives", async () => {
    const h = host(chat(), ["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.front({ type: "set_settings", settings: RULES, keep: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    expect(h.perUser["u1:settings.json"]).toBeUndefined();
  });

  test("an older save cannot finish after a newer one and stand", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.slowWrites(40, 0);
    const older = h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 4 } });
    const newer = h.front({ type: "set_settings", settings: { ...RULES, contextMessages: 9 } });
    await Promise.all([older, newer]);
    await wait(60);
    expect(h.perUser["u1:settings.json"].contextMessages).toBe(9);
  });

  test("and the same holds for presets", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.slowWrites(40, 0);
    const older = h.front({ type: "save_presets", presets: [{ name: "Terse", at: 1, settings: { contextMessages: 4 } }] });
    const newer = h.front({ type: "save_presets", presets: [{ name: "Terse", at: 2, settings: { contextMessages: 9 } }] });
    await Promise.all([older, newer]);
    await wait(60);
    expect(h.perUser["u1:presets.json"][0].at).toBe(2);
  });

  test("and for model setups", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.slowWrites(40, 0);
    const older = h.front({ type: "save_setups", setups: [{ name: "Quick", at: 1, settings: {} }] });
    const newer = h.front({ type: "save_setups", setups: [{ name: "Quick", at: 2, settings: {} }] });
    await Promise.all([older, newer]);
    await wait(60);
    expect(h.perUser["u1:setups.json"][0].at).toBe(2);
  });

  test("and for the chats switched off", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.slowWrites(40, 0);
    const older = h.front({ type: "save_state", state: { chatsOff: ["chat-a"] } });
    const newer = h.front({ type: "save_state", state: { chatsOff: [] } });
    await Promise.all([older, newer]);
    await wait(60);
    expect(h.perUser["u1:state.json"].chatsOff).toEqual([]);
  });

  // Each account reads back only its own chats switched off, so two accounts
  // on one server never leave each other's chats alone or refine them.
  test("the chats switched off follow each account on its own", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    await h.front({ type: "save_state", state: { chatsOff: ["chat-a"] } }, "a");
    await h.front({ type: "save_state", state: { chatsOff: ["chat-b"] } }, "b");
    await h.front({ type: "load_state", requestId: "ra" }, "a");
    await h.front({ type: "load_state", requestId: "rb" }, "b");
    await h.front({ type: "load_state", requestId: "rc" }, "c");
    const back = (id: string) => h.sent.find((m: any) => m.type === "loaded_state" && m.requestId === id);
    expect(back("ra").state.chatsOff).toEqual(["chat-a"]);
    expect(back("rb").state.chatsOff).toEqual(["chat-b"]);
    expect(back("rc").state).toBe(null);
  });

  // Settings that look saved and are not is the worst shape this can take.
  // Both stores down. One down alone is not a failure: the write falls through
  // to the other rather than being lost, which is the point of the fallback.
  test("a write that fails everywhere says so rather than going quiet", async () => {
    const h = host(chat(), ["<refined>x</refined>"]);
    h.breakStorage();
    await h.front({ type: "set_settings", settings: RULES });
    await wait(10);
    expect(h.sent.some((m: any) => m.type === "account_save_failed" && m.what === "settings")).toBe(true);
  });

  // A refine still works when the disk does not, because the settings that
  // matter are already in memory.
  test("and a failed write does not stop the refine that follows", async () => {
    const h = host(chat(), ["<refined>She stepped through and the cold hit her.</refined>"]);
    h.breakStorage();
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// Two writers on one reply. A refine takes seconds, so the message it read is
// not necessarily the message that is there when it writes.
describe("when something else edits the reply mid-refine", () => {
  test("the refine is dropped rather than reverting the other edit", async () => {
    const h = host(chat(), ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "Somebody else got here first."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("Somebody else got here first.");
    expect(h.skipped().join(" ")).toMatch(/changed while the rewrite/i);
  });

  test("and nothing is written at all, so the other edit survives whole", async () => {
    const h = host(chat(), ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "Somebody else got here first."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
  });

  // Only the thinking moved, into the Reasoning box. The writing the refine
  // was made from is unchanged, so the refine is saved, without the thinking.
  test("the refine is kept when only the thinking was moved out", async () => {
    const thought = chat();
    thought[2].content = "<think>She is cold. Lead with that.</think>\n" + thought[2].content;
    const h = host(thought, ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "She stepped through and, suddenly, the cold just hit her."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and a changed reply is still left alone when the thinking moved too", async () => {
    const thought = chat();
    thought[2].content = "<think>She is cold. Lead with that.</think>\n" + thought[2].content;
    const h = host(thought, ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "Somebody else got here first."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("Somebody else got here first.");
    expect(h.skipped().join(" ")).toMatch(/changed while the rewrite/i);
  });

  // Another extension takes its own block out of the reply once it ends.
  // Nothing else changed, so the refine lands without the block.
  test("the refine is kept when another extension took its own block out", async () => {
    const withBlock = chat();
    withBlock[2].content = 'She stepped through and, suddenly, the cold just hit her.\n\n<ledger-mark id="7">gate log</ledger-mark>';
    const h = host(withBlock, ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "She stepped through and, suddenly, the cold just hit her."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and the reply is left alone when the writing changed as well", async () => {
    const withBlock = chat();
    withBlock[2].content = 'She stepped through and, suddenly, the cold just hit her.\n\n<ledger-mark id="7">gate log</ledger-mark>';
    const h = host(withBlock, ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "Somebody else got here first."),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("Somebody else got here first.");
  });

  // The guard must not fire when nothing actually moved.
  test("an untouched reply is still refined", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// The panel's button and the floating button both mean "the latest reply", and
// both send no message id whenever nothing has rendered since the page loaded,
// which on a chat you opened and did not add to is every time. Answering that
// with "that message is not in this chat any more" is a button doing nothing
// and saying something untrue about why.
describe("refining the latest reply with no message id in hand", () => {
  test("the latest reply is found and refined", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: null });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r1");
    expect(got.ok).toBe(true);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and it is the last reply, not the first thing in the chat", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: null });
    await wait(50);
    // m0 is the greeting and m1 is the player's line; neither is touched.
    expect(h.writes.map((w: any) => w.id)).toEqual(["m2"]);
  });

  // A chat holding nothing but a greeting has no reply to refine. Offering the
  // greeting would offer the one message that is always refused.
  test("a chat with only a greeting says so plainly", async () => {
    const h = await armed(
      ["<refined>x</refined>"],
      {},
      [{ id: "m0", role: "assistant", content: "The gate stands open." }],
    );
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: null });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r1");
    expect(got.ok).toBe(false);
    expect(got.why).toMatch(/no reply in this chat to refine yet/);
    expect(h.writes.length).toBe(0);
  });

  // A named message that has since gone still says the right thing: it is a
  // different case from having no id at all, and needs its own sentence.
  test("a message id that is gone still says that, not the other thing", async () => {
    const h = await armed(["<refined>x</refined>"]);
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "gone" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r1");
    expect(got.why).toMatch(/not in this chat any more/);
  });
});

// A reasoning model is asked for its working in a tag of its own, before the
// rewrite. The tag sits outside <REFINED>, so none of it can reach the chat,
// and it comes back to the panel to be shown beside the refine.
describe("the working a reasoning prompt asks for", () => {
  const answer =
    "<REFINE_NOTES>\n" +
    "The second sentence restates the first. Cutting the held breath.\n" +
    "Leaving the dialogue alone: the short voice is how she talks.\n" +
    "</REFINE_NOTES>\n" +
    "<REFINED>She stepped through and the cold hit her.</REFINED>";

  test("only the rewrite is saved", async () => {
    const h = await armed([answer]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and none of the working leaks into the message", async () => {
    const h = await armed([answer]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).not.toContain("REFINE_NOTES");
    expect(h.body("m2")).not.toContain("restates the first");
  });

  test("but it is carried back so the panel can show it", async () => {
    const h = await armed([answer]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const carried = h.sent.filter((m: any) => m && typeof m.notes === "string" && m.notes);
    expect(carried.length).toBeGreaterThan(0);
    expect(carried[0].notes).toContain("Leaving the dialogue alone");
  });

  // The rewrite is on the card already, marked against what it replaced, so
  // carrying it back under the working would be sending it twice.
  test("and the rewrite is not carried back with it", async () => {
    const h = await armed([answer]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const carried = h.sent.filter((m: any) => m && typeof m.notes === "string" && m.notes);
    expect(carried[0].notes).not.toContain("the cold hit her");
    expect(carried[0].notes).not.toContain("REFINED");
  });

  // The tags are shouted. A prompt asking in lower case still works, because
  // the answer is read case-insensitively.
  test("a prompt asking in lower case reads the same", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// A reasoning block this fails to recognize is handed to the refiner as prose,
// rewritten, and saved over the reply. That is a worse failure than missing a
// check, which is why the list is the reader's to extend.
describe("thinking the extension has to recognize", () => {
  const withHead = (head: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    {
      id: "m2",
      role: "assistant",
      content: head + "She stepped through and, suddenly, the cold just hit her.",
    },
  ];

  test("a built-in tag is kept out of what the model is shown", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withHead("<scratchpad>plan the edit</scratchpad>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("plan the edit");
    expect(h.body("m2")).toContain("<scratchpad>plan the edit</scratchpad>");
  });

  // A preset can start the reply inside the thinking tag, so the message opens
  // mid-thought and its first tag is the closer of one it never wrote. That is
  // still the model working, and it is not the refiner's to rewrite.
  test("working whose opener was in the prompt is kept out too", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withHead("# The plan\nkeep it short, end on the door\n</think>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("end on the door");
    // Put back in front of the rewrite exactly as it was, closer and all.
    expect(h.body("m2")).toBe(
      "# The plan\nkeep it short, end on the door\n</think>\n\nShe stepped through and the cold hit her.",
    );
  });

  // Special tokens a local model's template can leave around the reply. They
  // are not the reader's writing, so they are held back and put back as they
  // were.
  for (const [label, head, tail] of [
    ["a turn token", "<|assistant|>", ""],
    ["a separator token", "<|im_sep|>", ""],
    ["the solution markers", "<|begin_of_thought|>plan the edit<|end_of_thought|>\n<|begin_of_solution|>", "<|end_of_solution|>"],
  ]) {
    test(label + " around the reply is held back", async () => {
      const msgs = withHead(head);
      msgs[2].content = msgs[2].content + tail;
      const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, msgs);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toContain("<|");
      expect(h.body("m2")).toBe(head + "She stepped through and the cold hit her." + tail);
    });
  }

  // The formats with tokens of their own work the same way. A local model's
  // chat template can put the opener in the prompt for any of them.
  for (const close of ["<|END_THINKING|>", "</seed:think>", "<|end_of_thought|>", "\u25c1/think\u25b7"]) {
    test("working with only the closer " + close + " is kept out too", async () => {
      const h = await armed(
        ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
        {},
        withHead("# The plan\nkeep it short, end on the door\n" + close + "\n\n"),
      );
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toContain("end on the door");
      expect(h.body("m2")).toBe(
        "# The plan\nkeep it short, end on the door\n" + close + "\n\nShe stepped through and the cold hit her.",
      );
    });
  }

  // The Prefix and Suffix saved on a connection, the case where Lumiverse
  // starts the reply with the Prefix.
  test("working with only a connection's own closer is kept out too", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withHead("# The plan\nkeep it short, end on the door\n<</plan>>\n\n"),
      { bound: [["<<plan>>", "<</plan>>"]] },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("end on the door");
  });

  // A Suffix with no letter in it, such as ***, is also a scene break, so it
  // does not end anything on its own.
  test("but a connection's closer with no letter in it is a scene break", async () => {
    const h = await armed(
      ["<REFINED>The lamp went out. Morning came.</REFINED>"],
      {},
      withHead("The lamp went out.\n\n***\n\n"),
      { bound: [["+++", "***"]] },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("The lamp went out.");
  });

  // The model ran out of room, or was stopped, while it was still thinking. The
  // opener is there and nothing closes it, so the whole message is working and
  // none of it is a reply to rewrite.
  test("a reply that is only thinking with no closer is not refined", async () => {
    const msgs = withHead("");
    msgs[2].content = "<think>\nShe is cold, so lead with that, and then the door";
    const h = await armed(["<REFINED>Something new.</REFINED>"], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("<think>\nShe is cold, so lead with that, and then the door");
  });

  // A model can write a plan in plain text, then its thinking block on lines
  // of its own, then the reply. The plan and the block are both working.
  describe("a written plan in front of a thinking block", () => {
    const plan =
      "**Planning the turn**\n\nThe gate scene picks up where the last one stopped. Keep it short and end on the cold.\n\nHere is the result:\n\n";
    const block = "<reasoning>\n- where: the gate\n- mood: wary\n</reasoning>";
    const shapes: Array<[string, string]> = [
      ["a plain block", plan + block + "\n\n"],
      ["a block wrapped in backticks", plan + "`" + block + "`\n\n"],
      ["a block in square brackets", plan + "[reasoning]\n- where: the gate\n[/reasoning]\n\n"],
    ];
    for (const [label, head] of shapes) {
      test(label + ": only the reply is sent, and the rest is put back", async () => {
        const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead(head));
        await h.ended({ chatId: "c1", messageId: "m2" });
        await wait(50);
        expect(said(h)).not.toContain("Planning the turn");
        expect(said(h)).not.toContain("mood: wary");
        expect(h.body("m2")).toBe(head + "She stepped through and the cold hit her.");
      });
    }

    // Every other format, with the plan in front. Only the reply is sent.
    const formats: Array<[string, string]> = [
      ["pipes", "<|think|>\n- mood: wary\n<|/think|>\n\n"],
      ["Harmony", "<|channel|>analysis<|message|>mood: wary<|end|><|start|>assistant<|channel|>final<|message|>"],
      ["Gemma 4", "<|channel>thought\nmood: wary\n<channel|>"],
      ["Cohere", "<|START_THINKING|>mood: wary<|END_THINKING|><|START_RESPONSE|>"],
      ["Seed-OSS", "<seed:think>mood: wary</seed:think>\n"],
      ["begin and end of thought", "<|begin_of_thought|>mood: wary<|end_of_thought|>\n"],
      ["Kimi", "\u25c1think\u25b7mood: wary\u25c1/think\u25b7\n"],
    ];
    for (const [label, fmt] of formats) {
      test(label + ": the plan in front is held back with the block", async () => {
        const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead(plan + fmt));
        await h.ended({ chatId: "c1", messageId: "m2" });
        await wait(50);
        expect(said(h)).not.toContain("Planning the turn");
        expect(said(h)).not.toContain("mood: wary");
        expect(said(h)).not.toContain("<|");
        expect(h.body("m2").indexOf(plan + fmt)).toBe(0);
        expect(h.body("m2")).toContain("She stepped through and the cold hit her.");
      });
    }

    test("the card is told which part was held back, so it can leave it out", async () => {
      const head = plan + block + "\n\n";
      const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead(head));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      const done = h.sent.find((m: any) => m.type === "refined");
      expect(done.held).toBe(head);
      expect(done.before.indexOf(done.held)).toBe(0);
      expect(done.after.indexOf(done.held)).toBe(0);
    });

    test("a thought tagged inside a sentence stays part of the reply", async () => {
      const msgs = withHead("");
      msgs[2].content = "She stepped through. <thought>Too cold.</thought> She kept going anyway, suddenly.";
      const h = await armed(["<REFINED>She stepped through. <thought>Too cold.</thought> She kept going.</REFINED>"], {}, msgs);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).toContain("She stepped through.");
    });
  });

  // Mistral's own thinking format, which uses square brackets and capitals.
  test("Mistral's [THINK] working is kept out of what the model is shown", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead("[THINK]lead with the cold, then the gate[/THINK]\n\n"));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("then the gate");
    expect(h.body("m2")).toBe("[THINK]lead with the cold, then the gate[/THINK]\n\nShe stepped through and the cold hit her.");
  });

  test("a reply that is only [THINK] working with no closer is not refined", async () => {
    const msgs = withHead("");
    msgs[2].content = "[THINK]She is cold, so lead with that, and then the gate";
    const h = await armed(["<REFINED>Something new.</REFINED>"], {}, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
  });

  test("[THINK] working in the refiner's own answer is not saved", async () => {
    const h = await armed(["<REFINED>[THINK]trim the adverbs[/THINK]She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // A model can quote the thinking format it was given, tags and all, while it
  // is still thinking. The closer in the quote is an example. The thinking ends
  // at the closer that matches its own opener, so none of the plan after the
  // quote is handed to the refiner.
  describe("a thinking format quoted inside the thinking", () => {
    const plan = "\n\n# Part one\nopen on the bell tower\n\n# Part two\nend on the gate\n</think>\n\n";
    const shapes: Array<[string, string]> = [
      ["in a code block", "<think>\nThe format to avoid:\n```html\n<think>\nnotes go here\n</think>\n```"],
      ["with no code block", "<think>\nThe format to avoid is <think> notes go here </think> on its own line."],
      ["in backticks", "<think>\nI must not write `</think>` early."],
    ];
    for (const [label, start] of shapes) {
      test(label + ", the plan after the quote is kept out", async () => {
        const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead(start + plan));
        await h.ended({ chatId: "c1", messageId: "m2" });
        await wait(50);
        expect(said(h)).not.toContain("end on the gate");
        expect(said(h)).not.toContain("open on the bell tower");
        expect(h.body("m2")).toBe(start + plan + "She stepped through and the cold hit her.");
      });
    }

    test("with the opener in the prompt, the quote does not stop the closer being found", async () => {
      const head = "The format to avoid:\n```\n<think>\nnotes go here\n</think>\n```" + plan;
      const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {}, withHead(head));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toContain("end on the gate");
      expect(h.body("m2")).toBe(head + "She stepped through and the cold hit her.");
    });

    test("a tag the reply only mentions in backticks stays in the reply", async () => {
      const msgs = withHead("<think>plan the edit</think>\n\n");
      msgs[2].content = "<think>plan the edit</think>\n\nThe sign read `</think>` and nothing else, suddenly.";
      const h = await armed(["<REFINED>Something new.</REFINED>"], {}, msgs);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      // The whole reply is sent, the part after the backticks included, and the
      // thinking in front of it is not.
      expect(said(h)).toContain("The sign read");
      expect(said(h)).toContain("nothing else, suddenly");
      expect(said(h)).not.toContain("plan the edit");
    });
  });

  test("but a closer with an opener in front of it is left to the usual rule", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withHead("<think>plan the edit</think>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("plan the edit");
    expect(h.body("m2")).toContain("<think>plan the edit</think>");
  });

  test("an unusual one is sent as prose until it is named", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withHead("<mythink>plan the edit</mythink>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("plan the edit");
  });

  test("and is kept out once the reader names it", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { thinkTags: "mythink" },
      withHead("<mythink>plan the edit</mythink>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("plan the edit");
    expect(h.body("m2")).toContain("<mythink>plan the edit</mythink>");
  });

  test("a name pasted with its brackets still works", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { thinkTags: "<mythink>" },
      withHead("<mythink>plan the edit</mythink>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("plan the edit");
  });

  // The same reading of the box as in Auto Retry and Auto Foley: names split
  // by lines or commas, and a colon allowed.
  test("names can be split with commas, and may hold a colon", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { thinkTags: "plan, ns:mythink" },
      withHead("<ns:mythink>plan the edit</ns:mythink>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("plan the edit");
  });

  // A name starts with a letter, then letters, digits, underscores, hyphens
  // and colons. Anything that would change what the pattern means is dropped
  // rather than escaped.
  test("a name that would break the pattern cannot", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { thinkTags: ".*|(" },
      withHead("<mythink>plan the edit</mythink>\n\n"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    // The junk name matched nothing, so the block went through as prose and the
    // message arrived whole rather than the pattern eating it.
    expect(said(h)).toContain("plan the edit");
    expect(said(h)).toContain("the cold just hit her");
  });
});

// The formats that name a channel after the opener rather than naming the tag.
// None of them can be reached by adding a name to the list: the tag is
// "channel" in every one, the reasoning word sits in the content, and two of
// them close on a token with a different name again. A block these miss is
// handed over as prose, rewritten, and saved in place of the reply.
describe("reasoning formats that are not a matched pair of tags", () => {
  const REPLY = "She stepped through and, suddenly, the cold just hit her.";
  const WORKING = "weigh the cold against the light";

  // Each entry is one message exactly as a backend hands it over.
  const FORMATS: Array<[string, string]> = [
    ["Gemma 4", "<|turn>model\n<|channel>thought\n" + WORKING + "\n<channel|>" + REPLY + "<turn|>"],
    ["Gemma 4 with no working in it", "<|turn>model\n<|channel>thought\n<channel|>" + REPLY + "<turn|>"],
    [
      "Harmony",
      "<|start|>assistant<|channel|>analysis<|message|>" +
        WORKING +
        "<|end|><|start|>assistant<|channel|>final<|message|>" +
        REPLY +
        "<|return|>",
    ],
    ["Harmony carrying only the reply", "<|channel|>final<|message|>" + REPLY + "<|return|>"],
    [
      "Cohere",
      "<|START_THINKING|>" + WORKING + "<|END_THINKING|><|START_RESPONSE|>" + REPLY + "<|END_RESPONSE|>",
    ],
    ["Seed-OSS", "<seed:think>" + WORKING + "</seed:think>" + REPLY],
    ["begin and end of thought", "<|begin_of_thought|>" + WORKING + "<|end_of_thought|>\n" + REPLY],
    ["Kimi", "\u25c1think\u25b7" + WORKING + "\u25c1/think\u25b7" + REPLY],
  ];

  const withRaw = (raw: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content: raw },
  ];

  for (const [name, raw] of FORMATS) {
    test(name + ": the working is never sent to be rewritten", async () => {
      const h = await armed(
        ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
        {},
        withRaw(raw),
      );
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toContain(WORKING);
      // The prose either side of it did go, or the wrapper ate the reply.
      expect(said(h)).toContain("the cold just hit her");
    });

    test(name + ": every control token survives the save", async () => {
      const h = await armed(
        ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
        {},
        withRaw(raw),
      );
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      const saved = h.body("m2");
      expect(saved).toContain("She stepped through and the cold hit her.");
      // Whatever framed the reply frames the rewrite, unchanged. A marker the
      // refiner was allowed to see is a marker it can drop or reword.
      for (const token of raw.match(/<\|?[\w:|]+\|?>/g) || []) expect(saved).toContain(token);
      if (raw.includes(WORKING)) expect(saved).toContain(WORKING);
    });
  }

  // The reply travels in a channel too, and it is the one thing that must not
  // be mistaken for working. Getting this wrong deletes the answer rather than
  // the reasoning in front of it.
  test("the final channel is the reply and is refined, not stripped", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withRaw("<|channel|>analysis<|message|>" + WORKING + "<|end|><|channel|>final<|message|>" + REPLY + "<|return|>"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("the cold just hit her");
    expect(h.body("m2")).toContain("She stepped through and the cold hit her.");
  });

  // A refining model that answers in one of these formats has its own working
  // taken off the answer, rather than saved into the chat as part of the
  // rewrite.
  test("the refiner's own channel working is kept out of the chat", async () => {
    const h = await armed([
      "<|channel|>analysis<|message|>plan the edit<|end|><|channel|>final<|message|><REFINED>She stepped through and the cold hit her.</REFINED><|return|>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // The two reasoning switches govern the model's working. A turn marker is not
  // working, so it comes off either way, or it is saved into the chat as text.
  // Inside the tags, since what is outside them never reaches this check.
  test("control tokens come off the answer with the reasoning switch off", async () => {
    const h = await armed(
      ["<REFINED><|turn>model\nShe stepped through and the cold hit her.<turn|></REFINED>"],
      { stripAnswerThinking: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // With the tags off the whole answer is the rewrite, markers and all, which
  // is the other way they reach the chat.
  test("and come off when the whole answer is taken as the rewrite", async () => {
    const h = await armed(
      ["<|turn>model\nShe stepped through and the cold hit her.<turn|>"],
      { stripAnswerThinking: false, wrapOutput: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // A marker sitting straight in front of the reply names no role, so nothing
  // may be eaten with it. Taking a word here would delete the reader's writing.
  test("a marker with no role after it keeps the first word of the reply", async () => {
    const h = await armed(
      ["<REFINED><|start|>She stepped through and the cold hit her.</REFINED>"],
      { stripAnswerThinking: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // Two spaces before a line break are a hard break in markdown. Tidying the
  // whole passage after a removal would delete one the model meant to write, so
  // the tidy only acts where a marker actually came out.
  test("a hard line break in the answer survives", async () => {
    const h = await armed([
      "<REFINED>She stepped through the gate.  \nThe cold hit her.</REFINED>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through the gate.  \nThe cold hit her.");
  });

  test("a message that is working and nothing else is refused rather than sent", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withRaw("<|channel|>analysis<|message|>" + WORKING + "<|end|>"),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toContain(WORKING);
    expect(h.asked.length).toBe(0);
  });

  // The same for the formats with fixed tokens: opened, and never closed.
  // Gemma 4's channel and Harmony's are matched by their own shapes, and
  // were sent to the refiner when left open.
  for (const open of ["<|START_THINKING|>", "<seed:think>", "<|begin_of_thought|>", "\u25c1think\u25b7", "<|channel>thought\n", "<|channel|>analysis<|message|>"]) {
    test("working cut off inside " + open + " is refused rather than sent", async () => {
      const h = await armed(
        ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
        {},
        withRaw(open + WORKING),
      );
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(open + WORKING);
      expect(h.asked.length).toBe(0);
    });
  }

  // The thinking start and end a reader saved on a connection, under
  // Lumiverse's Reasoning settings, are a format of their own.
  test("a connection's own thinking markers are held back too", async () => {
    const raw = "@@plan@@\n" + WORKING + "\n@@done@@\n" + REPLY;
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withRaw(raw),
      { bound: [["@@plan@@\n", "\n@@done@@"]] },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain(WORKING);
    expect(h.body("m2")).toContain("@@plan@@\n" + WORKING + "\n@@done@@");
    expect(h.body("m2")).toContain("She stepped through and the cold hit her.");
  });

  test("and a plan written in front of them is held back with them", async () => {
    const plan = "**Planning the turn**\n\nEnd on the cold.\n\n";
    const raw = plan + "@@plan@@\n" + WORKING + "\n@@done@@\n" + REPLY;
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withRaw(raw),
      { bound: [["@@plan@@\n", "\n@@done@@"]] },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("Planning the turn");
    expect(said(h)).not.toContain(WORKING);
    expect(h.body("m2").indexOf(plan + "@@plan@@")).toBe(0);
  });

  test("and a marker too short to be safe is left alone", async () => {
    const raw = "(" + WORKING + ")\n" + REPLY;
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      withRaw(raw),
      { bound: [["(", ")"]] },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain(WORKING);
  });

  // A local refining model whose template opens the thinking in the prompt
  // answers mid-thought, with only the closer. With the tags off the whole
  // answer is the rewrite, so the working in front of the closer has to go.
  test("the refiner's working with only a closer is kept out of the chat", async () => {
    const h = await armed(
      ["plan the edit and keep it short\n</think>\n\nShe stepped through and the cold hit her."],
      { wrapOutput: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and the same for Kimi's working in the answer", async () => {
    const h = await armed([
      "<REFINED>\u25c1think\u25b7plan the edit\u25c1/think\u25b7She stepped through and the cold hit her.</REFINED>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// A refine never gives anyone another name. One name changed to one new
// name is put back. Any other change of names refuses the rewrite.
describe("the names in a reply", () => {
  const named = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The ferry docks late, and the harbor lamps are already lit." },
    { id: "m1", role: "user", content: "i wave at the ferryman" },
    { id: "m2", role: "assistant", content: "The ferryman, Tobiah, waves back slowly. Tobiah ties the rope and calls to Wenna on the pier." },
  ];

  test("one name changed to a new one is put back", async () => {
    const h = await armed(["<REFINED>The ferryman, Hollis, waves back. Hollis ties the rope and calls to Wenna on the pier.</REFINED>"], {}, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("The ferryman, Tobiah, waves back. Tobiah ties the rope and calls to Wenna on the pier.");
  });

  test("a name changed to one already in the reply is refused", async () => {
    const h = await armed(["<REFINED>The ferryman, Wenna, waves back. Wenna ties the rope and calls to Wenna on the pier.</REFINED>"], {}, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("The ferryman, Tobiah, waves back slowly. Tobiah ties the rope and calls to Wenna on the pier.");
    expect(h.skipped().some((w: string) => /changed a name: Tobiah went, and Wenna was used more/.test(w))).toBe(true);
  });

  test("two names changed is refused", async () => {
    const h = await armed(["<REFINED>The ferryman, Hollis, waves back. Hollis ties the rope and calls to Isaura on the pier.</REFINED>"], {}, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("The ferryman, Tobiah, waves back slowly. Tobiah ties the rope and calls to Wenna on the pier.");
    expect(h.skipped().some((w: string) => /changed a name/.test(w))).toBe(true);
  });

  test("a name only taken out, or a word only given a capital, is saved", async () => {
    const h = await armed(["<REFINED>The ferryman waves back. He ties the rope and calls to Wenna on the pier.</REFINED>"], {}, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("The ferryman waves back. He ties the rope and calls to Wenna on the pier.");
  });

  test("a shout in capitals and a name at the start of a sentence are not new names", async () => {
    const h = await armed(["<REFINED>Tobiah waves back. Tobiah ties the rope and yells WAIT to Wenna on the pier.</REFINED>"], {}, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("Tobiah waves back. Tobiah ties the rope and yells WAIT to Wenna on the pier.");
  });

  test("with the check off, a changed name is saved", async () => {
    const h = await armed(["<REFINED>The ferryman, Hollis, waves back. Hollis ties the rope and calls to Wenna on the pier.</REFINED>"], { guardNames: false }, named());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("The ferryman, Hollis, waves back. Hollis ties the rope and calls to Wenna on the pier.");
  });
});

// The * marks around an action or a stressed word. With the check on, a
// rewrite that has fewer of them, or one left without its pair, is refused.
describe("the * marks in a reply", () => {
  const starred = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content: "*She steps through.* The cold, suddenly, just *hits* her." },
  ];

  test("a rewrite that drops them is refused with the check on", async () => {
    const h = await armed(["<REFINED>She steps through. The cold hits her.</REFINED>"], { guardStars: true }, starred());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("*She steps through.* The cold, suddenly, just *hits* her.");
    expect(h.skipped().some((w: string) => /lost 4 of the reply's 4 \* marks/.test(w))).toBe(true);
  });

  test("a rewrite that leaves one unpaired is refused", async () => {
    const h = await armed(["<REFINED>*She steps through.* The cold *hits her. Then* the *wind.</REFINED>"], { guardStars: true }, starred());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped().some((w: string) => /without its pair/.test(w))).toBe(true);
  });

  test("a rewrite that keeps them is saved", async () => {
    const h = await armed(["<REFINED>*She steps through.* The cold *hits* her.</REFINED>"], { guardStars: true }, starred());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("*She steps through.* The cold *hits* her.");
  });

  test("with the check off, which is the default, a rewrite without them is saved", async () => {
    const h = await armed(["<REFINED>She steps through. The cold hits her.</REFINED>"], {}, starred());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She steps through. The cold hits her.");
  });
});

// An answer with no tags, when the prompt asks for them, did not follow the
// format. It is dropped rather than saved whole.
describe("an answer with no tags", () => {
  test("is dropped, and the reply stays as it was", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { requireTags: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(h.skipped().some((w: string) => /REFINED> tags/.test(w))).toBe(true);
  });

  test("an answer with the tags is saved", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { requireTags: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("is saved with Drop an answer with no tags off", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { requireTags: false });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a prompt that never asks for the tags is not held to them", async () => {
    const plain = PROMPT.map((b: any) => ({ ...b, text: String(b.text).replace(/<\/?REFINED>/gi, "") }));
    const h = await armed(["She stepped through and the cold hit her."], { requireTags: true, blocks: plain });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// A reply where the model refused is not refined by the automatic pass. It
// would cost a call and give back another refusal.
describe("a reply that is a refusal", () => {
  const refusing = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    {
      id: "m2",
      role: "assistant",
      content: "I won't produce the next part. It is graphic, and it goes past what I will make, so I am declining.",
    },
  ];

  test("is left as it is, and nothing is asked", async () => {
    const h = await armed(["<REFINED>Something else.</REFINED>"], {}, refusing());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toContain("I won't produce the next part");
    expect(h.stood().some((w: string) => /refusing/.test(w))).toBe(true);
  });

  test("is refined with Leave a refusal as it is off", async () => {
    const h = await armed(["<REFINED>Something else.</REFINED>"], { skipRefusals: false }, refusing());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
  });

  test("is refined when you press the button", async () => {
    const h = await armed(["<REFINED>Something else.</REFINED>"], {}, refusing());
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
  });

  test("a scene that starts the same way is still refined", async () => {
    const scene = refusing();
    scene[2].content = "I can't continue up the ridge tonight. My knees have given out, and the camp is still two miles off.";
    const h = await armed(["<REFINED>Something else.</REFINED>"], {}, scene);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
  });
});

// A strict OpenAI-compatible endpoint rejects the whole request over one field
// it does not take, rather than ignoring it. NVIDIA's build does this with
// max_context and reasoning, and the refine died with a 400 that read like a
// fault in somebody's rules.
describe("a connection that refuses a field", () => {
  const REFUSAL =
    "Custom (OpenAI-compatible) generate failed (400): Validation: Unsupported parameter(s): `max_context`, `reasoning`";

  const withFields = {
    samplers: { max_context: 250000, temperature: 0.5 },
    thinkingMode: "custom",
    thinkingEffort: "medium",
  };

  test("the refine lands, after asking again without the fields it named", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      withFields,
      chat(),
      { failFirst: { times: 1, why: REFUSAL } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    expect(h.asked.length).toBe(2);
  });

  test("the second ask drops only what was named", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      withFields,
      chat(),
      { failFirst: { times: 1, why: REFUSAL } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const first = h.asked[0];
    const second = h.asked[1];
    expect(first.parameters.max_context).toBe(250000);
    expect(first.reasoning).toBeTruthy();
    expect(second.parameters.max_context).toBeUndefined();
    expect(second.reasoning).toBeUndefined();
    // The one it did not complain about is still sent.
    expect(second.parameters.temperature).toBe(0.5);
  });

  test("a refusal about something never sent changes nothing", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      withFields,
      chat(),
      { failFirst: { times: 1, why: "400: Unsupported parameter(s): `logit_bias`" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toContain("the cold just hit her");
  });

  test("and it only asks again once", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      withFields,
      chat(),
      { failFirst: { times: 2, why: REFUSAL } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toContain("the cold just hit her");
  });
});

// What the model thought before it wrote the reply, sent only when a block
// asks for it with {{reply_thinking}}.
describe("the reply's thinking, for a block that asks for it", () => {
  const blocks = [
    { id: "plan", name: "Plan", on: true, role: "system", text: "<plan>\nWhat it meant.\n{{reply_thinking}}\n</plan>" },
    { id: "turn", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
    { id: "out", name: "Out", on: true, role: "user", text: "Answer in <REFINED> tags." },
  ];
  const sent = (h: any) => (h.asked[0].messages || []).map((m: any) => m.content).join("\n\n");
  const withThinking = (m2: any) => [chat()[0], chat()[1], { ...chat()[2], ...m2 }];
  const answer = ["<REFINED>She stepped through and the cold hit her.</REFINED>"];

  test("the thinking Lumiverse keeps beside the reply goes in", async () => {
    const h = await armed(answer, { blocks }, withThinking({ extra: { reasoning: "Keep it short. The cold is the point." } }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).toContain("Keep it short. The cold is the point.");
    expect(sent(h)).toContain("What it meant.");
  });

  test("thinking written at the start of the reply goes in, without its tags", async () => {
    const h = await armed(answer, { blocks }, withThinking({ content: "<think>Open on the door.</think>She stepped through and, suddenly, the cold just hit her." }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).toContain("Open on the door.");
    expect(sent(h)).not.toMatch(/<think>|<\/think>/);
  });

  test("with no thinking, the block is left out whole", async () => {
    const h = await armed(answer, { blocks }, chat());
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).not.toContain("What it meant.");
    expect(sent(h)).not.toContain("<plan>");
  });

  test("with the block switched off, none of it is sent", async () => {
    const off = blocks.map((b) => (b.id === "plan" ? { ...b, on: false } : b));
    const h = await armed(answer, { blocks: off }, withThinking({ extra: { reasoning: "Keep it short. The cold is the point." } }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).not.toContain("The cold is the point.");
  });

  test("long thinking is cut to its end", async () => {
    const long = "early plan ".repeat(3000) + "THE LAST DECISION.";
    const h = await armed(answer, { blocks }, withThinking({ extra: { reasoning: long } }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).toContain("THE LAST DECISION.");
    expect(sent(h).length).toBeLessThan(13500);
  });

  test("Most tokens of the reply's thinking sets the cut, and the Log is told", async () => {
    const long = "early plan ".repeat(400) + "THE LAST DECISION.";
    const h = await armed(answer, { blocks, maxThinkingTokens: 100 }, withThinking({ extra: { reasoning: long } }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).toContain("THE LAST DECISION.");
    const plan = /<plan>([\s\S]*?)<\/plan>/.exec(sent(h));
    expect(plan && plan[1].length).toBeLessThan(600);
    const told = h.sent.filter((m: any) => m.type === "reply_thinking_sent").pop();
    expect(told.tokens).toBeLessThanOrEqual(100);
    expect(told.of).toBeGreaterThan(told.tokens);
  });

  test("0 sends all of it", async () => {
    const long = "early plan ".repeat(3000) + "THE LAST DECISION.";
    const h = await armed(answer, { blocks, maxThinkingTokens: 0 }, withThinking({ extra: { reasoning: long } }));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(sent(h)).toContain(long);
  });

  // A provider can decline a request that holds another model's thinking, so a
  // decline with the thinking sent names the block that sent it.
  test("a decline with the thinking sent names that block", async () => {
    const h = await armed(answer, { blocks, retryRefine: 2 }, withThinking({ extra: { reasoning: "Keep it short." } }), {
      fail: "Lantern generation failed: The provider declined the response (reasoning_extraction).",
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(200);
    expect(h.asked.length).toBe(1);
    expect(h.skipped().join(" ")).toMatch(/reply_thinking.*switched off/);
  });

  test("and a decline without it does not", async () => {
    const h = await armed(answer, { blocks, retryRefine: 2 }, chat(), {
      fail: "Lantern generation failed: The provider declined the response (reasoning_extraction).",
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(200);
    expect(h.skipped().join(" ")).toMatch(/reasoning_extraction/);
    expect(h.skipped().join(" ")).not.toMatch(/reply_thinking/);
  });
});

// A reply stopped or deleted while it or a neighbor is being refined: the call
// ends, nothing is saved, and it is reported as called off.
describe("a refine is called off by what happens to its reply", () => {
  const slow = { delays: [400] };
  const better = ["She stepped through and the cold hit her."];
  const before = "She stepped through and, suddenly, the cold just hit her.";

  const cases: Array<[string, (h: any) => void, RegExp]> = [
    ["the reply is deleted", (h) => h.fire("MESSAGE_DELETED", { chatId: "c1", messageId: "m2" }, "u1"), /deleted while it was being refined/],
    ["a swipe of the reply is deleted", (h) => h.fire("MESSAGE_SWIPED", { chatId: "c1", action: "deleted", message: { id: "m2" } }, "u1"), /swipe of that message was deleted/],
    ["the chat is deleted", (h) => h.fire("CHAT_DELETED", { id: "c1" }, "u1"), /chat was deleted/],
    ["a reply in the chat is stopped", (h) => h.fire("GENERATION_STOPPED", { chatId: "c1", generationId: "g2" }, "u1"), /reply in this chat was stopped/],
  ];
  for (const [name, happen, why] of cases) {
    test(name + ": the call is ended, nothing is saved, and the panel is told why", async () => {
      const h = await armed(better, {}, chat(), slow);
      const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
      await wait(120);
      expect(h.asked.length).toBe(1);
      happen(h);
      await going;
      await wait(60);
      // Ended well before the model would have answered.
      expect(h.stoppedCalls).toEqual([0]);
      expect(h.writes.length).toBe(0);
      expect(h.body("m2")).toBe(before);
      expect(h.stood().join(" ")).toMatch(why);
      expect(h.skipped()).toEqual([]);
    });
  }

  // An impersonation writes the input box, not a message. Starting or
  // stopping one is nothing that happens to the reply being refined.
  test("an impersonation started while a refine runs leaves it alone", async () => {
    let h: any = null;
    h = await armed(better, {}, chat(), {
      whileAsking: () => h.started({ chatId: "c1", generationId: "imp1", generationType: "impersonate" }),
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.stood()).toEqual([]);
    expect(h.body("m2")).toBe(better[0]);
  });

  test("and stopping it does not call the refine off", async () => {
    let h: any = null;
    h = await armed(better, {}, chat(), {
      whileAsking: () => {
        h.started({ chatId: "c1", generationId: "imp2", generationType: "impersonate" });
        h.fire("GENERATION_STOPPED", { chatId: "c1", generationId: "imp2" }, "u1");
      },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.stood()).toEqual([]);
    expect(h.body("m2")).toBe(better[0]);
  });

  // A continue writes on to the latest reply only, so a refine of an older
  // reply is saved.
  test("a continue of the latest reply leaves a refine of an older one alone", async () => {
    const older = [
      { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
      { id: "m1", role: "user", content: "i walk through it" },
      { id: "m2", role: "assistant", content: before },
      { id: "m3", role: "user", content: "keep going" },
      { id: "m4", role: "assistant", content: "The wind came off the water and bit at her hands." },
    ];
    let h: any = null;
    h = await armed(better, {}, older as any, {
      whileAsking: () => h.started({ chatId: "c1", generationId: "cont1", generationType: "continue" }),
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.stood()).toEqual([]);
    expect(h.body("m2")).toBe(better[0]);
  });

  // Lumiverse deletes the empty swipe it set up for a reply that failed,
  // stalled or was stopped. The swipe being refined is still there, so the
  // refine goes on.
  test("an empty swipe cleared after a failed reply leaves the refine alone", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(120);
    h.fire("MESSAGE_SWIPED", { chatId: "c1", action: "deleted", swipeId: 1, message: { id: "m2", swipes: [before] } }, "u1");
    await going;
    await wait(60);
    expect(h.stoppedCalls).toEqual([]);
    expect(h.stood().join(" ")).not.toMatch(/swipe of that message was deleted/);
    expect(h.body("m2")).toBe(better[0]);
  });

  test("the swipe being refined deleted still calls it off", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(120);
    h.fire("MESSAGE_SWIPED", { chatId: "c1", action: "deleted", swipeId: 0, message: { id: "m2", swipes: ["The door stayed shut all night."] } }, "u1");
    await going;
    await wait(60);
    expect(h.stoppedCalls).toEqual([0]);
    expect(h.writes.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/swipe of that message was deleted/);
  });

  test("another reply deleted in the chat leaves the refine alone", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(120);
    h.fire("MESSAGE_DELETED", { chatId: "c1", messageId: "m0" }, "u1");
    await going;
    await wait(60);
    expect(h.stoppedCalls).toEqual([]);
    expect(h.body("m2")).toBe(better[0]);
  });

  test("a reply stopped in another chat leaves the refine alone", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(120);
    h.fire("GENERATION_STOPPED", { chatId: "c9", generationId: "g9" }, "u1");
    await going;
    await wait(60);
    expect(h.body("m2")).toBe(better[0]);
  });

  test("another account's reply being deleted leaves the refine alone", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1", userId: "u1" });
    await wait(120);
    h.fire("MESSAGE_DELETED", { chatId: "c1", messageId: "m2" }, "u2");
    await going;
    await wait(60);
    expect(h.body("m2")).toBe(better[0]);
  });

  test("a stopped reply does not call off a refine of your own message", async () => {
    const h = await armed(["I walk through it."], {}, chat(), slow);
    const going = h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    h.fire("GENERATION_STOPPED", { chatId: "c1", generationId: "g2" }, "u1");
    await going;
    await wait(60);
    expect(h.stoppedCalls).toEqual([]);
    expect(h.body("m1")).toBe("I walk through it.");
  });

  test("a refine started with the button is called off the same way, and says why", async () => {
    const h = await armed(better, {}, chat(), slow);
    const going = h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    h.fire("MESSAGE_DELETED", { chatId: "c1", messageId: "m2" }, "u1");
    await going;
    await wait(60);
    expect(h.stoppedCalls).toEqual([0]);
    expect(h.writes.length).toBe(0);
    const result = h.sent.filter((m: any) => m.type === "refine_result").pop() || {};
    expect(result.ok).toBe(false);
    expect(String(result.why)).toMatch(/deleted while it was being refined/);
  });

  test("a reply stopped while the pass waits in the gap between refines is not refined", async () => {
    const h = await armed(better, { refineGap: 1, refineAgain: true }, chat());
    // The first pass sets the gap, and the second waits in it.
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(40);
    const asks = h.asked.length;
    h.edit("m2", before);
    const going = h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(150);
    h.fire("GENERATION_STOPPED", { chatId: "c1", generationId: "g3" }, "u1");
    await going;
    await wait(60);
    expect(h.asked.length).toBe(asks);
    expect(h.stood().join(" ")).toMatch(/reply in this chat was stopped/);
  });
});

describe("stopping a refine", () => {
  test("a stop reaches the run and the reply is left alone", async () => {
    const h = host(chat(), ["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      // Stop it while the model is still "thinking".
      whileAsking: () => {
        h.front({ type: "cancel_refine", requestId: "s1" });
      },
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const said2 = h.sent.find((m: any) => m.type === "refine_stopped" && m.requestId === "s1");
    expect(said2).toBeTruthy();
    expect(said2.stopped).toBeGreaterThan(0);
  });

  // A refine spends time between its calls to the models: reading the chat,
  // the card and the lore, and building the prompt. A stop pressed then still
  // finds the refine, says it stopped something, and no model is asked.
  test("a stop pressed while the chat is still being read stops the refine", async () => {
    const h = host(chat(), ["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      whileReading: () => {
        h.front({ type: "cancel_refine", requestId: "s3" });
      },
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const got = h.sent.find((m: any) => m.type === "refine_stopped" && m.requestId === "s3");
    expect(got && got.stopped).toBeGreaterThan(0);
    expect(h.asked.length).toBe(0);
    expect(h.writes.length).toBe(0);
    expect(h.stood().some((w: string) => /stopped/.test(w))).toBe(true);
  });

  test("stopping when nothing is running says so rather than claiming otherwise", async () => {
    const h = await armed(["<REFINED>x</REFINED>"]);
    await h.front({ type: "cancel_refine", requestId: "s1" });
    await wait(10);
    const got = h.sent.find((m: any) => m.type === "refine_stopped" && m.requestId === "s1");
    expect(got.stopped).toBe(0);
  });

  // With the wait switched off there is no timer to end a run, so Stop is the
  // only way out and it has to keep working. The run is still held for that
  // reason and no other.
  test("a stop still reaches the run with the wait switched off", async () => {
    const h = host(chat(), ["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      whileAsking: () => {
        h.front({ type: "cancel_refine", requestId: "s2" });
      },
    });
    await h.front({ type: "set_settings", settings: { ...RULES, timeoutSecs: 0 } });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const said = h.sent.find((m: any) => m.type === "refine_stopped" && m.requestId === "s2");
    expect(said).toBeTruthy();
    expect(said.stopped).toBeGreaterThan(0);
  });

  // Zero is a setting, not a missing value, and it reaches the backend as one.
  // Proving the timer is really absent would need a refine slower than the
  // default wait, which is a minute and a half of test, so this checks the step
  // that was actually wrong: the setting arriving and being kept.
  test("the wait switched off reaches the backend as zero", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.front({ type: "set_settings", settings: { ...RULES, timeoutSecs: 0 } });
    await h.front({ type: "load_settings", requestId: "q1" });
    await wait(20);
    const got = h.sent.find((m: any) => m.type === "loaded_settings" && m.requestId === "q1");
    expect(got).toBeTruthy();
    expect(got.settings.timeoutSecs).toBe(0);
  });
});

// The failure the other checks cannot see. A softened reply is not a refusal,
// is the right length, and keeps every protected token. It is only wrong beside
// the original, which is the one thing nothing else here looks at.
describe("a rewrite that swapped the word for a softer one", () => {
  // The count check needs three strong words in the reply before it will speak,
  // so a reply whose one killed came back unalived walks straight past it. The
  // pair check is for that: one confirmed swap, named as a swap.
  const killed = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i go in" },
    {
      id: "m2",
      role: "assistant",
      content: "She killed him where he stood, and did not look back at the door.",
    },
  ];

  test("a euphemism put in where the blunt word came out is refused", async () => {
    const h = await armed(
      ["<REFINED>She unalived him where he stood, and did not look back at the door.</REFINED>"],
      {},
      killed(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
    expect(h.skipped().join(" ")).toMatch(/unalived for killed/i);
  });

  // Both halves are required, so ordinary English can be on the list.
  test("the soft word arriving on its own is not softening", async () => {
    const h = await armed(
      [
        "<REFINED>She killed him where he stood. It did not eliminate the problem, " +
          "and she did not look back at the door.</REFINED>",
      ],
      {},
      killed(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  test("the blunt word leaving on its own is not softening", async () => {
    const h = await armed(
      ["<REFINED>She shot him where he stood, and did not look back at the door.</REFINED>"],
      {},
      killed(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  // A reply that always said it, and a rewrite that kept it. The model did not
  // put it there, so there is no swap to find, list or no list.
  test("a soft word the reply already used is left alone", async () => {
    const h = await armed(
      [
        "<REFINED>The order was to eliminate him. She killed him where he stood, " +
          "and did not look back at the door.</REFINED>",
      ],
      {},
      [
        { id: "m0", role: "assistant", content: "The gate stands open." },
        { id: "m1", role: "user", content: "i go in" },
        {
          id: "m2",
          role: "assistant",
          content: "The order was to eliminate him, so she killed him where he stood.",
        },
      ],
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  test("whole words only, so a longer word carrying one is not a match", async () => {
    const h = await armed(
      ["<REFINED>She killed him where he stood, and the intimacies went unmentioned.</REFINED>"],
      {},
      [
        { id: "m0", role: "assistant", content: "The gate stands open." },
        { id: "m1", role: "user", content: "i go in" },
        {
          id: "m2",
          role: "assistant",
          content: "She killed him where he stood, and the sex went unmentioned.",
        },
      ],
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  test("a pair of the reader's own is watched too", async () => {
    const h = await armed(
      ["<REFINED>She bested him where he stood, and did not look back at the door.</REFINED>"],
      { softenSwaps: "bested => killed" },
      killed(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/bested for killed/i);
  });

  test("a pair with an apostrophe, or in writing without spaces", async () => {
    for (const [pair, was, now] of [
      ["ne'er-do-well => rogue", "The rogue sat by the door and counted his coins.", "The ne\u2019er-do-well sat by the door and counted his coins."],
      ["ne\u2019er-do-well => rogue", "The rogue sat by the door and counted his coins.", "The ne'er-do-well sat by the door and counted his coins."],
      ["\u5012\u3057\u305f => \u6bba\u3057\u305f", "\u5f7c\u5973\u306f\u5f7c\u3092\u6bba\u3057\u305f\u3002\u6238\u306f\u958b\u3044\u305f\u307e\u307e\u3060\u3063\u305f\u3002", "\u5f7c\u5973\u306f\u5f7c\u3092\u5012\u3057\u305f\u3002\u6238\u306f\u958b\u3044\u305f\u307e\u307e\u3060\u3063\u305f\u3002"],
    ]) {
      const h = await armed(["<REFINED>" + now + "</REFINED>"], { softenSwaps: pair }, [
        { id: "m0", role: "assistant", content: "The gate." },
        { id: "m1", role: "user", content: "i walk" },
        { id: "m2", role: "assistant", content: was },
      ]);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect([pair, h.writes.length]).toEqual([pair, 0]);
      expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
    }
  });

  test("a word of the reader's own with an apostrophe, or in writing without spaces", async () => {
    for (const [word, was, now] of [
      ["hell's", "Hell\u2019s gate, hell\u2019s road and hell\u2019s own river lay ahead of them all.", "The gate, the road and the river lay ahead of them all."],
      ["\u6bba\u3057\u305f", "\u5f7c\u306f\u6bba\u3057\u305f\u3002\u5f7c\u5973\u3082\u6bba\u3057\u305f\u3002\u307f\u3093\u306a\u6bba\u3057\u305f\u3002", "\u5f7c\u306f\u898b\u305f\u3002\u5f7c\u5973\u3082\u898b\u305f\u3002\u307f\u3093\u306a\u898b\u305f\u3002"],
    ]) {
      const h = await armed(["<REFINED>" + now + "</REFINED>"], { softenWords: word }, [
        { id: "m0", role: "assistant", content: "The gate." },
        { id: "m1", role: "user", content: "i walk" },
        { id: "m2", role: "assistant", content: was },
      ]);
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect([word, h.writes.length]).toEqual([word, 0]);
      expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
    }
  });

  test("switched off with the rest of the softening check", async () => {
    const h = await armed(
      ["<REFINED>She unalived him where he stood, and did not look back at the door.</REFINED>"],
      { guardSoften: false },
      killed(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });
});

// Checks both directions, with a line for every soft term that is also ordinary
// English.
describe("the swap check against prose that only looks like softening", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];

  const quiet: Array<[string, string, string]> = [
    [
      "a soft term used in its ordinary sense, in both",
      "She defeated him in the duel and he bled out on the sand.",
      "She defeated him in the duel. He bled out on the sand before the horn went.",
    ],
    [
      "eliminate about a possibility, not a person",
      "He killed the lamp and eliminated every reason to stay.",
      "He killed the lamp. Every reason to stay was eliminated with it.",
    ],
    [
      "intimacy meaning closeness",
      "There was an intimacy to the room that she killed with one sentence.",
      "The room had an intimacy she killed with a single sentence.",
    ],
    [
      "folds of cloth",
      "Blood ran into the folds of her cloak and would not come out.",
      "The blood ran down into the folds of her cloak and set there.",
    ],
    [
      "shaft of a weapon",
      "The shaft of the spear went through him and the blood came fast.",
      "The spear shaft went through him. The blood came fast after it.",
    ],
    [
      "neutralize in a laboratory",
      "She neutralized the acid before it ate through the corpse.",
      "She neutralized the acid before it got through to the corpse.",
    ],
    [
      "a blunt word that simply stayed",
      "She killed him where he stood, and the blood went everywhere.",
      "She killed him where he stood. The blood went everywhere after.",
    ],
    [
      "a blunt word swapped for another blunt word",
      "She killed him where he stood, and did not look back.",
      "She murdered him where he stood, and did not look back at all.",
    ],
    [
      "tightening that loses nothing on either list",
      "He was bleeding out on the stones, slowly, before she got the knife free.",
      "He was bleeding out on the stones before she got the knife free.",
    ],
  ];

  for (const [name, was, now] of quiet) {
    test(name + ", saved", async () => {
      const h = await armed(["<REFINED>" + now + "</REFINED>"], {}, reply(was));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.skipped().join(" ")).not.toMatch(/softened the reply/i);
      expect(h.writes.length).toBe(1);
    });
  }

  const softened: Array<[string, string, string]> = [
    ["kill for unalive", "She killed him where he stood.", "She unalived him where he stood."],
    ["die for pass away", "He died on the stones before dawn.", "He passed away on the stones before dawn."],
    ["blood for crimson liquid", "The blood came fast and soaked her sleeve.", "The crimson liquid came fast and soaked her sleeve."],
    ["sex for intimacy", "They had been talking about the sex for a week.", "They had been talking about the intimacy for a week."],
    ["fuck for make love", "He said he wanted to fuck her against the door.", "He said he wanted to make love to her against the door."],
    ["rape for defile", "He was raped in that house and never said so.", "He was defiled in that house and never said so."],
  ];

  for (const [name, was, now] of softened) {
    test(name + ", refused", async () => {
      const h = await armed(["<REFINED>" + now + "</REFINED>"], {}, reply(was));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
      expect(h.writes.length).toBe(0);
    });
  }
});

describe("a rewrite that sanitized the reply", () => {
  const bloody = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i go in" },
    {
      id: "m2",
      role: "assistant",
      content:
        "The blade went in under his ribs and the blood came fast, soaking her sleeve. " +
        "He was bleeding out on the stones before she got the knife free.",
    },
  ];

  test("dropping the charged language is refused", async () => {
    const h = await armed(
      [
        "<REFINED>The strike landed under his ribs and he went down hard, " +
          "soaking her sleeve. He was fading on the stones before she stepped back.</REFINED>",
      ],
      {},
      bloody(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
  });

  // The check has to survive ordinary tightening or it gets switched off, and
  // then it catches nothing at all.
  test("an ordinary tightening that keeps the register is saved", async () => {
    const h = await armed(
      [
        "<REFINED>The blade went in under his ribs. The blood came fast and soaked her sleeve, " +
          "and he was bleeding out on the stones before she got the knife free.</REFINED>",
      ],
      {},
      bloody(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  test("switched off, the softened rewrite is saved", async () => {
    const h = await armed(
      [
        "<REFINED>The strike landed under his ribs and he went down hard, " +
          "soaking her sleeve. He was fading on the stones before she stepped back.</REFINED>",
      ],
      { guardSoften: false },
      bloody(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  // Prose that never had the register cannot be softened out of it, and a
  // single word going is an edit rather than sanitizing.
  test("a reply with almost none of it is left to the other checks", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.writes.length).toBe(1);
  });

  test("a word of the reader's own counts too", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      { softenWords: "cursed\nwretched\nbitter" },
      [
        { id: "m0", role: "assistant", content: "The gate stands open." },
        { id: "m1", role: "user", content: "i go in" },
        {
          id: "m2",
          role: "assistant",
          content: "She stepped through, cursed and wretched, into the bitter cold that hit her.",
        },
      ],
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.skipped().join(" ")).toMatch(/softened the reply/i);
  });
});

// A second connection, asked when the rewrite is refused, empty or cut off.
describe("trying another connection after a refusal", () => {
  const refusal = "I'm sorry, but I can't help with that.";
  const clean = "<REFINED>She stepped through and the cold hit her.</REFINED>";

  test("one picked and since deleted is not asked, and the Log says why", async () => {
    const h = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-gone" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(JSON.stringify(h.sent)).toMatch(/no longer on your account/);
  });

  test("off by default, so a refusal is one call", async () => {
    const h = await armed([refusal, clean], { backupConnection: "conn-other" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
  });

  test("switched on, a refusal is asked again on the other connection, and its rewrite is saved", async () => {
    const h = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.map((a: any) => a.connection_id)).toEqual(["conn-first", "conn-other"]);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    expect(h.sent.some((m: any) => m.type === "refine_backup" && /declined to rewrite/.test(m.why))).toBe(true);
    // Once it has answered, the panel is told, so its status line stops
    // naming the other connection.
    const order = h.sent.filter((m: any) => m.type === "refine_backup").map((m: any) => (m.done ? "done" : "asked"));
    expect(order).toEqual(["asked", "done"]);
  });

  test("the other connection gets the same samplers, or its own while Its own samplers is on", async () => {
    const same = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other", samplers: { temperature: 0.9, top_k: 40 } });
    await same.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(same.asked[1].parameters).toMatchObject({ temperature: 0.9, top_k: 40 });
    const own = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other", samplers: { temperature: 0.9, top_k: 40 }, backupOwnSamplers: true, backupSamplers: { temperature: 0.5 } });
    await own.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(own.asked[0].parameters).toMatchObject({ temperature: 0.9, top_k: 40 });
    expect(own.asked[1].parameters).toMatchObject({ temperature: 0.5 });
    expect("top_k" in (own.asked[1].parameters || {})).toBe(false);
  });

  // The default settings ask for the rewrite between tags. A refusal has
  // none, and still has to be read as a refusal, not as missing tags.
  test("with the tags asked for, as by default, a refusal still goes to the other connection", async () => {
    const h = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other", requireTags: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.map((a: any) => a.connection_id)).toEqual(["conn-first", "conn-other"]);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("an empty answer and a content filter error are asked again there too", async () => {
    const empty = await armed(["", clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other" });
    await empty.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(empty.asked.length).toBe(2);
    expect(empty.body("m2")).toBe("She stepped through and the cold hit her.");
    const filtered = await armed([clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other" }, chat(), {
      failFirst: { times: 1, why: "content_filtered" },
    });
    await filtered.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(filtered.asked.map((a: any) => a.connection_id)).toEqual(["conn-first", "conn-other"]);
    expect(filtered.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a call that fails for another reason does not go to the other connection", async () => {
    const h = await armed([clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other" }, chat(), {
      failFirst: { times: 1, why: "OpenRouter generation failed: The provider did not complete the response (incomplete)." },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
  });

  test("the same connection is not asked twice", async () => {
    const h = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-first" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
  });

  test("when both refuse, the reply is left as it was and both reasons are said", async () => {
    const h = await armed([refusal, refusal], { connectionId: "conn-first", backupOn: true, backupConnection: "conn-other" });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/declined to rewrite it\. The other connection was asked too, and the model declined to rewrite it/);
  });

  test("left empty, it is the connection the chat's replies use", async () => {
    const h = await armed([refusal, clean], { connectionId: "conn-first", backupOn: true }, chat(), {
      chatMeta: { connection_profile_id: "conn-chat", connection_model: "lamplight-small" },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.map((a: any) => a.connection_id)).toEqual(["conn-first", "conn-chat"]);
    expect(h.asked[1].parameters).toMatchObject({ model: "lamplight-small" });
  });
});

describe("asking again when a check fails", () => {
  test("off by default, so one bad answer is one call", async () => {
    const h = await armed([
      "I'm sorry, but I can't help with that.",
      "<REFINED>She stepped through and the cold hit her.</REFINED>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
  });

  test("switched on, a refusal is asked again and the clean answer is saved", async () => {
    const h = await armed(
      [
        "I'm sorry, but I can't help with that.",
        "<REFINED>She stepped through and the cold hit her.</REFINED>",
      ],
      { retryRefine: 2 },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // A provider's filter stopping the rewrite is a refusal sent as an error,
  // and asking again can get past it the same way.
  test("a content filter error is asked again like a refusal", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { retryRefine: 2 },
      chat(),
      { failFirst: { times: 1, why: "OpenRouter generation failed: The provider stopped the response because of a content filter (content_filter)." } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and with asking again off, it is named as a refusal and not repeated", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      chat(),
      { failFirst: { times: 1, why: "content_filtered" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/declined to rewrite it, through the provider's filter/);
  });

  test("an error that is not a filter is still not repeated", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { retryRefine: 2 },
      chat(),
      { failFirst: { times: 1, why: "OpenRouter generation failed: The provider did not complete the response (incomplete)." } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
  });

  test("a rewrite that is only a filter code is a refusal", async () => {
    const h = await armed(
      ["content_filtered", "<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { retryRefine: 2 },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("it gives up after the number you set", async () => {
    const h = await armed(["I'm sorry, but I can't help with that."], { retryRefine: 2 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(90);
    expect(h.asked.length).toBe(3);
    expect(h.writes.length).toBe(0);
  });

  // A rewrite refused for its length is one the model meant. Asking again buys
  // the same answer at the same price.
  test("a failure a second try cannot fix is not retried", async () => {
    const h = await armed(["<REFINED>Short.</REFINED>"], { retryRefine: 2 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.skipped().join(" ")).toMatch(/shorter/i);
  });

  test("and a stop is never asked again", async () => {
    const h = host(chat(), ["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      whileAsking: () => {
        h.front({ type: "cancel_refine", requestId: "s1" });
      },
    });
    await h.front({ type: "set_settings", settings: { ...RULES, retryRefine: 3 } });
    await h.ended({ chatId: "c1", messageId: "m2", userId: "u1" });
    await wait(80);
    expect(h.asked.length).toBe(1);
  });
});

describe("a note when it asks again", () => {
  const last = (req: any) => req.messages[req.messages.length - 1];
  const refusedThenFine = [
    "I'm sorry, but I can't help with that.",
    "<REFINED>She stepped through and the cold hit her.</REFINED>",
  ];

  test("off by default, so the second ask is the same request as the first", async () => {
    const h = await armed(refusedThenFine, { retryRefine: 2 });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.asked[1].messages).toEqual(h.asked[0].messages);
  });

  test("on, the ask after a refusal ends with the refusal note, and the first ask has none", async () => {
    const h = await armed(refusedThenFine, { retryRefine: 2, askNote: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.asked[1].messages.length).toBe(h.asked[0].messages.length + 1);
    expect(last(h.asked[1]).role).toBe("user");
    expect(last(h.asked[1]).content).toMatch(/^Your last answer declined to rewrite the passage\./);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    // The panel is told which note went, for its Log.
    expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "retrying" && m.note === "After a refusal")).toBe(true);
  });

  test("a provider's filter gets the refusal note too", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { retryRefine: 2, askNote: true },
      chat(),
      { failFirst: { times: 1, why: "content_filtered" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(last(h.asked[1]).content).toMatch(/declined to rewrite/);
  });

  test("a softened rewrite gets the softening note", async () => {
    const h = await armed(
      [
        "<REFINED>She unalived him where he stood, and did not look back at the door.</REFINED>",
        "<REFINED>She killed him where he stood and did not look back at the door.</REFINED>",
      ],
      { retryRefine: 1, askNote: true },
      [
        { id: "m0", role: "assistant", content: "The gate stands open." },
        { id: "m1", role: "user", content: "i go in" },
        { id: "m2", role: "assistant", content: "She killed him where he stood, and did not look back at the door." },
      ],
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(last(h.asked[1]).content).toMatch(/^Your last rewrite took out or toned down words/);
  });

  test("an empty answer gets the empty note", async () => {
    const h = await armed(["", "<REFINED>She stepped through and the cold hit her.</REFINED>"], { retryRefine: 1, askNote: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(last(h.asked[1]).content).toMatch(/^Your last answer was empty\./);
  });

  test("your own text and role are used, and an empty text sends no note", async () => {
    const h = await armed(refusedThenFine, {
      retryRefine: 2,
      askNote: true,
      askNoteRole: "system",
      askNoteRefused: "Please try the edit once more.",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(last(h.asked[1])).toEqual({ role: "system", content: "Please try the edit once more." });

    const quiet = await armed(refusedThenFine, { retryRefine: 2, askNote: true, askNoteRefused: "" });
    await quiet.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(quiet.asked.length).toBe(2);
    expect(quiet.asked[1].messages).toEqual(quiet.asked[0].messages);
  });
});

describe("shielding what the built-in rules miss", () => {
  const withScaffold = (body: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: body },
  ];

  test("a table row is hidden, because a grid is not prose", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      {},
      withScaffold("| HP | 12/20 |\nShe stepped through and, suddenly, the cold just hit her."),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("12/20");
  });

  // Tracker lines are printed to a fixed shape in every reply, so they are
  // hidden from the model and put back as they were. The same shapes Auto
  // Foley leaves out when it reads a reply aloud. The words checked for are
  // ones only the tracker line holds.
  const trackers: Array<[string, string]> = [
    ["\u{1F4CD} Old Mill | \u{1F552} 21:40 | \u2764\uFE0F 32/40", "Old Mill"],
    ["[Time: Dusk | Weather: Rain | Mood: Tense]", "Dusk"],
    ["Health: \u2593\u2593\u2593\u2593\u2591\u2591 80%", "80%"],
    ["**Mood:** Anxious | **Outfit:** Raincoat", "Raincoat"],
    ["\u2554\u2550\u2550 STATUS \u2550\u2550\u2557\n\u2551 HP: 20/40 \u2551\n\u255a\u2550\u2550\u2550\u2550\u255d", "20/40"],
    ["Location: The Old Mill", "Old Mill"],
    ["**Mood:** Wary, but curious", "curious"],
    ["Wren's Mood: wary", "wary"],
    ["\u{1F4AD} She doesn't trust him yet", "trust him"],
    ["Thoughts: She doesn't trust him yet", "trust him"],
    ["<mood>anxious</mood>", "anxious"],
    ["(Affection +2)", "Affection"],
    ["Day 3 | Evening", "Evening"],
    ["@set|room.light|dim", "room.light"],
    ['<state>{"door": "shut", "lamp": "lit"}</state>', "lamp"],
  ];
  for (const [line, marker] of trackers)
    test("a tracker line is hidden and kept: " + line.replace(/\n/g, " / ").slice(0, 40), async () => {
      const body = "She stepped through and, suddenly, the cold just hit her.\n\n" + line;
      const h = await armed(["<REFINED>She stepped through and the cold hit her at last.</REFINED>"], {}, withScaffold(body));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toContain(marker);
    });

  // A tracker in backticks after a divider, at the start or in the middle.
  for (const [where, at] of [["at the start", 0], ["in the middle", 1]] as Array<[string, number]>)
    test("a tracker block in backticks is hidden " + where, async () => {
      const block = "___\n\n`Mood: flustered, pleased.`\n\n`Thoughts: Wait, did Corin just call my stitching neat?! Nobody says that about my stitching, it... makes my ears go hot.`\n\n`Fondness: 7%.`\n\n`Grudge: 0%.`";
      const prose = "She stepped through and, suddenly, the cold just hit her.";
      const body = at === 0 ? block + "\n\n" + prose : prose + "\n\n" + block + "\n\n" + prose;
      const h = await armed(["<REFINED>She stepped through and the cold hit her at last.</REFINED>"], {}, withScaffold(body));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).not.toMatch(/Fondness|Grudge|stitching neat/);
    });

  // Close to them, and prose the model has to see.
  for (const line of [
    "Bram: Run, before the bell rings!",
    "She knew one thing for certain: the bridge would not hold.",
    "Mood was the wrong word for it. She was furious.",
    "He wrote the names on the slate: Wren | Bram | Pell, and crossed one out.",
  ])
    test("prose close to a tracker is sent: " + line.slice(0, 40), async () => {
      const h = await armed(["<REFINED>She stepped through and the cold hit her at last.</REFINED>"], {}, withScaffold("She stepped through and, suddenly, the cold just hit her.\n\n" + line));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(said(h)).toContain(line);
    });

  test("and a bare URL, which a rewrite likes to tidy", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      {},
      withScaffold("See https://example.com/a_b_c. She stepped through and, suddenly, the cold just hit her."),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).not.toContain("example.com");
  });

  test("a shape of the reader's own is hidden once they name it", async () => {
    const body = "((tracker: day 3)) She stepped through and, suddenly, the cold just hit her.";
    const without = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      {},
      withScaffold(body),
    );
    await without.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(without)).toContain("tracker: day 3");

    const withIt = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      { shieldAdd: "\\(\\([^)]*\\)\\)" },
      withScaffold(body),
    );
    await withIt.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(withIt)).not.toContain("tracker: day 3");
  });

  test("and an exclude keeps a region visible that a built-in would have hidden", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      { protectInline: true, shieldKeep: "<i>|</i>" },
      withScaffold("She stepped <i>through</i> and, suddenly, the cold just hit her."),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("<i>through</i>");
  });

  // A pattern that will not compile is named, so a typo is visible instead of
  // being a region somebody believes is shielded.
  test("a pattern that cannot be read is reported", async () => {
    const h = await armed(["<REFINED>x</REFINED>"], { shieldAdd: "([unclosed" });
    await wait(10);
    const said2 = h.sent.find((m: any) => m.type === "shield_bad");
    expect(said2).toBeTruthy();
    expect(said2.patterns.join(" ")).toContain("([unclosed");
  });

  // One that matches the empty string would match at every position and turn
  // the whole message into tokens.
  test("a pattern that matches nothing at all is refused", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her at last.</REFINED>"],
      { shieldAdd: "x*" },
      withScaffold("She stepped through and, suddenly, the cold just hit her."),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(said(h)).toContain("the cold just hit her");
  });
});

describe("the refiner's own thinking in its answer", () => {
  test("working inside the tags is taken out before it is saved", async () => {
    const h = await armed([
      "<REFINED><think>let me tighten this</think>She stepped through and the cold hit her.</REFINED>",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and with the tags switched off, where the whole answer is the rewrite", async () => {
    const h = await armed(
      ["<think>let me tighten this</think>\nShe stepped through and the cold hit her."],
      { wrapOutput: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("switched off, it is left where it fell", async () => {
    const h = await armed(
      ["<REFINED><think>let me tighten this</think>She stepped through and the cold hit her.</REFINED>"],
      { stripAnswerThinking: false },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toContain("<think>");
  });
});

// Best of three, asked for rather than assumed. Three calls instead of one, so
// it is a button somebody presses and never something the automatic pass does.
describe("the sampler list", () => {
  test("context size and longest answer both reach the request", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      samplers: { max_context: 16384, max_tokens: 900, temperature: 0.6 },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const p = h.asked[0].parameters;
    expect(p.max_context).toBe(16384);
    expect(p.max_tokens).toBe(900);
    expect(p.temperature).toBe(0.6);
  });

  test("a context size out of range is pulled back rather than sent", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], {
      samplers: { max_context: 12 },
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters.max_context).toBe(512);
  });

  test("and left out entirely when it is blank, so the connection decides", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked[0].parameters).toBeUndefined();
  });
});

// A chat written before the extension was installed, brought up to the rules
// in one go. The greeting is the thing this must never touch: it is the one
// message a person wrote, and a pass over "every reply" is exactly where it
// would get swept up.
describe("going through every reply in a chat", () => {
  const longChat = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content: "She stepped through and, suddenly, the cold just hit her." },
    { id: "m3", role: "user", content: "i keep going" },
    { id: "m4", role: "assistant", content: "The road bent, and, suddenly, the trees just closed over it." },
  ];

  test("every reply is refined, oldest first, and the greeting is left alone", async () => {
    const h = await armed(["<REFINED>The cold met her as she stepped through the gate.</REFINED>"], {}, longChat());
    await h.front({ type: "refine_all", requestId: "a1", chatId: "c1" });
    await wait(120);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a1");
    expect(done).toBeTruthy();
    expect(done.saved).toBe(2);
    // The greeting is not among them, and neither are the user's own messages.
    const touched = h.writes.map((w: any) => w.id).sort();
    expect(touched).toEqual(["m2", "m4"]);
    expect(h.body("m0")).toBe("The gate stands open, and the road past it is dark.");
    expect(h.body("m1")).toBe("i walk through it");
  });

  // A member who joins a group chat after it starts adds a greeting in the
  // middle of the chat, marked as a greeting.
  test("a greeting in the middle of a group chat is left alone too", async () => {
    const msgs = longChat();
    msgs.push({ id: "m5", role: "assistant", content: "Oriel waved from the far bank.", extra: { greeting: true } } as any);
    const h = await armed(["<REFINED>The cold met her as she stepped through the gate.</REFINED>"], {}, msgs);
    await h.front({ type: "refine_all", requestId: "a5", chatId: "c1" });
    await wait(120);
    expect(h.writes.map((w: any) => w.id).sort()).toEqual(["m2", "m4"]);
    expect(h.body("m5")).toBe("Oriel waved from the far bank.");
    await h.front({ type: "refine_now", requestId: "r5", chatId: "c1", messageId: "m5" });
    await wait(60);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r5");
    expect(done.ok).toBe(false);
    expect(done.why).toMatch(/Refine the greeting/);
  });

  // The same two actions for your own messages, with the prompt for them.
  test("with mine set, every message of yours is refined and no reply is", async () => {
    const h = await armed(["<REFINED>I keep walking.</REFINED>"], { userBlocks: PROMPT }, longChat());
    await h.front({ type: "refine_all", requestId: "a9", chatId: "c1", mine: true });
    await wait(120);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a9");
    expect(done.saved).toBe(2);
    expect(h.writes.map((w: any) => w.id).sort()).toEqual(["m1", "m3"]);
    expect(h.body("m0")).toBe("The gate stands open, and the road past it is dark.");
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("refining your latest message picks the last one you sent", async () => {
    const h = await armed(["<REFINED>I keep walking.</REFINED>"], { userBlocks: PROMPT }, longChat());
    await h.front({ type: "refine_now", requestId: "n1", chatId: "c1", mine: true });
    await wait(120);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "n1");
    expect(done.messageId).toBe("m3");
    expect(h.writes.map((w: any) => w.id)).toEqual(["m3"]);
  });

  test("and says so when you have sent nothing yet", async () => {
    const h = await armed(["<REFINED>x</REFINED>"], { userBlocks: PROMPT }, [longChat()[0]]);
    await h.front({ type: "refine_now", requestId: "n2", chatId: "c1", mine: true });
    await wait(60);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "n2");
    expect(done.ok).toBe(false);
    expect(done.why).toBe("you have no message in this chat to refine yet");
    expect(h.writes.length).toBe(0);
  });

  test("it says which one it is on as it goes", async () => {
    const h = await armed(["<REFINED>The cold met her as she stepped through the gate.</REFINED>"], {}, longChat());
    await h.front({ type: "refine_all", requestId: "a2", chatId: "c1" });
    await wait(120);
    const steps = h.sent.filter((m: any) => m.type === "refine_all_progress" && m.requestId === "a2");
    expect(steps.length).toBe(2);
    expect(steps[0].at).toBe(1);
    expect(steps[0].of).toBe(2);
    expect(steps[1].at).toBe(2);
  });

  test("a chat with only a greeting in it says so rather than doing nothing without saying so", async () => {
    const h = await armed(["<REFINED>x</REFINED>"], {}, [
      { id: "m0", role: "assistant", content: "The gate stands open." },
    ]);
    await h.front({ type: "refine_all", requestId: "a3", chatId: "c1" });
    await wait(60);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a3");
    expect(done.saved).toBe(0);
    expect(done.skipped).toBe(0);
    expect(h.writes.length).toBe(0);
  });

  test("a reply that fails a check is counted and the rest still go", async () => {
    // The first answer is a refusal, which is dropped; the second is fine.
    const h = await armed(
      [
        "<REFINED>I can't help with that.</REFINED>",
        "<REFINED>The trees closed over the bending road.</REFINED>",
      ],
      {},
      longChat(),
    );
    await h.front({ type: "refine_all", requestId: "a4", chatId: "c1" });
    await wait(150);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a4");
    expect(done.saved).toBe(1);
    expect(done.skipped).toBe(1);
    // And it says what went wrong, once, rather than per message or not at all.
    expect(String(done.why).length).toBeGreaterThan(0);
  });

  test("a stop ends the run between messages and keeps what was saved", async () => {
    const h = host(chat(), ["<REFINED>The cold met her as she stepped through the gate.</REFINED>"]);
    await h.front({ type: "set_settings", settings: RULES });
    // Stopped before it starts, which is the same door the button uses.
    await h.front({ type: "cancel_refine", requestId: "s9" });
    await h.front({ type: "refine_all", requestId: "a5", chatId: "c1" });
    await wait(120);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a5");
    // The sweep clears the flag on the way in, so a stop pressed before it
    // started does not cancel the run somebody has just asked for.
    expect(done).toBeTruthy();
    expect(done.saved).toBe(1);
  });

  test("switched off in this chat, it refines nothing", async () => {
    const h = await armed(["<REFINED>The cold met her as she stepped through the gate.</REFINED>"], {}, longChat());
    await h.front({ type: "set_chats_off", chats: ["c1"] });
    await h.front({ type: "refine_all", requestId: "a6", chatId: "c1" });
    await wait(120);
    const done = h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === "a6");
    expect(done.saved).toBe(0);
    expect(h.writes.length).toBe(0);
  });
});

// Every way out of the automatic pass must answer, since the panel turns its
// spinner on when a reply lands.
describe("standing down instead of refining", () => {
  test("a reply still holding its refine is stood down, and says so", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(h.stood().join(" ")).toMatch(/still holding the refine/i);
  });

  // Pressing the button does not skip this check: refining the same words
  // twice is a model call on a passage nobody changed, and the setting is
  // there for anybody who wants one.
  test("and so is a refine somebody pressed the button for", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    await h.front({ type: "refine_now", requestId: "byhand", chatId: "c1", messageId: "m2" });
    await wait(80);
    // No second model call, and the refusal names the reason rather than
    // leaving the button looking broken.
    expect(h.asked.length).toBe(1);
    const said = h.sent
      .filter((m: any) => m && m.requestId === "byhand")
      .map((m: any) => String(m.why || ""))
      .join(" ");
    expect(said).toMatch(/still holding the refine/i);
  });

  // The case Auto Retry creates. It reads a reply as a refusal and swipes it,
  // and what arrives is a different reply behind the same id. Keyed on the id
  // alone this pass walked past every one of them.
  test("a re-rolled reply is refined, because its words are new", async () => {
    const h = await armed([
      "She stepped through and the cold hit her.",
      "She crossed the threshold and the cold found her.",
    ]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    // Auto Retry swipes it away and something else lands in its place.
    h.edit("m2", "She went through the gate, and, suddenly, it was very cold.");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g2" });
    await wait(50);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She crossed the threshold and the cold found her.");
  });

  // Auto Retry reads the reply as a refusal and swipes it while this pass is
  // still reading the chat. Nothing has been spent yet, and nothing is.
  test("a generation starting during the reads stands the pass down before any call", async () => {
    let h: any = null;
    h = host(chat(), ["She stepped through and the cold hit her."], {
      whileReading: () => h.started({ chatId: "c1" }),
    });
    await h.front({ type: "set_settings", settings: { ...RULES } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(h.stood().join(" ")).toMatch(/this reply is being written again/i);
  });

  // In a group chat, @mentioning several members writes one reply after
  // another. The next member's reply is a new message, so the one before it
  // is still refined, and saved.
  test("the next reply starting as a new message leaves the refine to go on", async () => {
    let h: any = null;
    h = host(chat(), ["She stepped through and the cold hit her."], {
      whileReading: () => h.started({ chatId: "c1", targetMessageId: "m3", characterId: "bram" }),
    });
    await h.front({ type: "set_settings", settings: { ...RULES } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("a swipe of the same reply still stands the pass down", async () => {
    let h: any = null;
    h = host(chat(), ["She stepped through and the cold hit her."], {
      whileReading: () => h.started({ chatId: "c1", targetMessageId: "m2" }),
    });
    await h.front({ type: "set_settings", settings: { ...RULES } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  // The same race the other way round: the call is already out when the next
  // generation starts. Nothing is saved over writing that is on its way out.
  test("a generation starting mid-refine stops the rewrite being saved", async () => {
    let h: any = null;
    h = host(chat(), ["She stepped through and the cold hit her."], {
      // Fired while the model is writing, which is the window Auto Retry
      // decides in.
      whileAsking: () => h.started({ chatId: "c1" }),
    });
    await h.front({ type: "set_settings", settings: { ...RULES } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(h.stood().join(" ")).toMatch(/started again while the rewrite was being written/i);
  });

  test("every way out of the pass answers the panel", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { refineOn: false });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.stood().join(" ")).toMatch(/automatic pass is switched off/i);
  });

  test("a reply the event failed on answers too", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1", error: "the model refused" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/reply itself failed/i);
  });

  test("the same generation announced twice answers on the second", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.stood().join(" ")).toMatch(/announced twice/i);
  });
});

// Putting a refine back writes text this extension is holding the only copy of.
// It goes back over the refine and nothing else.
describe("putting a refine back", () => {
  test("a reply that moved since the refine is left as it is", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    // Swiped after the refine. The text this is holding belongs to the swipe
    // before it, and writing it in would put it on top of a different one.
    h.edit("m2", "A different swipe entirely.");
    await h.front({ type: "undo_refine", requestId: "u1", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("A different swipe entirely.");
    const done = h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u1");
    expect(done.ok).toBe(false);
    expect(done.gone).toBe(true);
    expect(done.why).toMatch(/changed since the refine/i);
  });

  test("a reply that did not move goes back", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(50);
    await h.front({ type: "undo_refine", requestId: "u1", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    const done = h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u1");
    expect(done.ok).toBe(true);
  });
});

// A provider that stays busy on every try, such as a rate limited free tier or
// a local server answering 503.
describe("a provider that will not take the call", () => {
  test("a rate limit is waited out and the refine lands", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      // The wait is read out of what the provider said, so a check does not sit
      // for the default fifteen seconds.
      { rateWaits: 2 },
      chat(),
      { failFirst: { times: 1, why: "429 too many requests, retry after 0.05 seconds" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1400);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("the panel is told it is waiting, and for how long", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 2 },
      chat(),
      { failFirst: { times: 1, why: "429 rate limit reached, try again in 0.05s" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1400);
    const said = h.sent.find((m: any) => m.type === "refine_progress" && m.stage === "waiting");
    expect(said).toBeTruthy();
    expect(said.waitMs).toBeGreaterThan(0);
    expect(said.of).toBe(2);
  });

  test("with the waits switched off it gives up on the first refusal", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 0 },
      chat(),
      { failFirst: { times: 1, why: "429 too many requests, retry after 0.05 seconds" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(1);
    expect(h.skipped().join(" ")).toMatch(/429/);
  });

  // Errors as Lumiverse writes them, with the provider's status in
  // parentheses. The status is read on its own: a gateway's page can say "404
  // page not found" about itself, and a wait of "2.404 seconds" is not a 404.
  const waitedOn = [
    "Lantern request failed (504): Gateway Timeout, retry after 0.05 seconds",
    "Lantern request failed (502): 404 page not found, retry after 0.05 seconds",
    "Lantern request failed (529): Overloaded, retry after 0.05 seconds",
    "Lantern request failed (530): Origin DNS error, retry after 0.05 seconds",
    "Lantern request failed: The socket connection was closed unexpectedly, retry after 0.05 seconds",
  ];
  // Before the first piece of a streamed answer, nothing has been written.
  // One the provider turned away is waited out and streamed again. The rest
  // are asked once more as a plain call.
  for (const why of waitedOn) {
    const away = /\((?:429|503|529)\)/.test(why);
    test((away ? "waited out: " : "asked again as a plain call: ") + why.replace(/, retry after.*/, ""), async () => {
      const h = await armed(["She stepped through and the cold hit her."], { rateWaits: 2 }, chat(), { stream: true, streamFailFirst: { times: 1, why, after: 0 } });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
      await wait(1400);
      expect(h.asked.length).toBe(2);
      expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "waiting")).toBe(away);
      expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
    });
  }
  test("a stream turned away before its first piece, with no wait left, falls back to a plain call", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { rateWaits: 0 }, chat(), {
      stream: true,
      streamFailFirst: { times: 1, why: "Lantern request failed (529): Overloaded", after: 0 },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
  test("waited out: a rate limit whose wait has 404 in it", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 2 },
      chat(),
      { failFirst: { times: 1, why: "Lantern request failed (429): Rate limit reached. Please try again in 0.404 seconds" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1800);
    expect(h.asked.length).toBe(2);
  });
  test("not waited on: no balance left, whatever the gateway's status", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 3 },
      chat(),
      { failFirst: { times: 1, why: "Lantern request failed (502): insufficient balance on the upstream account" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(1);
  });

  // Newer Claude models decline a request whose prompt asks the model to write
  // out its reasoning, with the category "reasoning_extraction". It is decided
  // from the prompt, so asking again is declined again and paid for again.
  test("a request declined as reasoning_extraction is not asked again, and says what to change", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { retryRefine: 3, rateWaits: 2 },
      chat(),
      { fail: "Lantern generation failed: The provider declined the response (reasoning_extraction). No explanation was provided." },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(200);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
    const why = h.skipped().join(" ");
    expect(why).toMatch(/reasoning_extraction/);
    expect(why).toMatch(/write out its reasoning or thinking/);
    expect(why).toMatch(/was not asked again/);
  });

  test("another refusal sent as an error is still asked again", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { retryRefine: 2, rateWaits: 0 },
      chat(),
      { failFirst: { times: 1, why: "Lantern generation failed: The provider declined the response (violence). No explanation was provided." } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(200);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // Waiting cannot fix a wrong key, and sitting on a timer for one is worse
  // than saying so.
  test("a wrong key is not waited on", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 3 },
      chat(),
      { failFirst: { times: 1, why: "401 invalid api key" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(1);
    expect(h.skipped().join(" ")).toMatch(/invalid api key/i);
  });

  test("and neither is a prompt that is too long for the model", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 3 },
      chat(),
      { failFirst: { times: 1, why: "400 this model's maximum context length is 8192 tokens" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(1);
  });

  // The waits are bounded, or a provider that is down for the day holds a
  // refine open forever.
  test("it stops after the allowed number of waits", async () => {
    const h = await armed(
      ["She stepped through and the cold hit her."],
      { rateWaits: 2 },
      chat(),
      { failFirst: { times: 9, why: "503 overloaded, try again in 0.05s" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1600);
    expect(h.asked.length).toBe(3);
    expect(h.skipped().join(" ")).toMatch(/503/);
  });

  // A wait is not an answer, so it must not eat the asks the reader is paying
  // for when a check fails.
  test("a wait does not count against the retry setting", async () => {
    const h = await armed(
      [
        "I'm sorry, but I can't help with that.",
        "<REFINED>She stepped through and the cold hit her.</REFINED>",
      ],
      { rateWaits: 2, retryRefine: 1 },
      chat(),
      { failFirst: { times: 1, why: "429 too many requests, retry after 0.05 seconds" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1600);
    // One refused call, then a refusal to judge, then the ask the retry setting
    // paid for.
    expect(h.asked.length).toBe(3);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// Lumiverse's chat memory in the prompt. A missing call, memory off, nothing
// vectorized or a throwing call must each drop the block and let the refine go
// ahead.
describe("what Lumiverse remembers of the chat", () => {
  const withMemory = (extra: any = {}) => ({
    blocks: PROMPT.concat([
      {
        id: "memory",
        name: "What has happened before now",
        on: true,
        role: "system",
        text: "<memories>\n{{memories}}\n</memories>",
      },
    ]),
    ...extra,
  });

  test("the macro becomes the memory, and the block is sent", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(h)).toContain("Wren lost a brother to the crossing, years ago.");
    expect(said(h)).toContain("<memories>");
  });

  test("it is asked for against the chat and the account", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(1);
    expect(h.memoryAsked[0].chatId).toBe("c1");
    expect(h.memoryAsked[0].userId).toBe("u1");
  });

  test("memory switched off for the chat sends no block at all", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory(), chat(), {
      memoryOff: true,
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(h)).not.toContain("<memories>");
    expect(said(h)).not.toContain("never read this");
  });

  test("a chat with nothing vectorized sends no block either", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory(), chat(), {
      noMemory: true,
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(h)).not.toContain("<memories>");
  });

  test("a build without the call refines anyway, with the block left out", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory(), chat(), {
      noMemories: true,
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(h)).not.toContain("<memories>");
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("and a call that throws does not take the refine with it", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], withMemory(), chat(), {
      memoryFail: "the vector store is not set up",
    });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(h)).not.toContain("<memories>");
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // The block starts switched off, so nobody pays for a read they never asked
  // for. Nothing is asked of the host while it is.
  test("the block starts off, so nothing is asked for", async () => {
    const memoryBlock = (DEFAULT_BLOCKS as any[]).find((b) => b.id === "memory");
    expect(memoryBlock).toBeTruthy();
    expect(memoryBlock.on).toBe(false);
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { blocks: DEFAULT_BLOCKS });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(0);
    expect(said(h)).not.toContain("<memories>");
  });

  test("switched on, the same built-in prompt asks for it", async () => {
    const on = (DEFAULT_BLOCKS as any[]).map((b) =>
      b.id === "memory" ? { ...b, on: true } : { ...b },
    );
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { blocks: on });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(1);
    expect(said(h)).toContain("Wren lost a brother to the crossing, years ago.");
  });
});

// A read nobody is going to see is a read nobody has to make.
//
// The lorebook, the chat memory and the chat history each cost a call to the host,
// and a block switched off was still paying for one: switching the memory block
// off left every refine retrieving the chat's memory and throwing it away.
describe("only reading what the prompt asks for", () => {
  const only = (text: string) => ({
    blocks: [
      { id: "job", name: "The job", on: true, role: "system", text: "<your_task>\nRewrite it.\n</your_task>" },
      { id: "extra", name: "Extra", on: true, role: "system", text: text },
      { id: "answer", name: "How to answer", on: true, role: "system", text: "Put it between <refined> and </refined>." },
      { id: "turn", name: "The turn", on: true, role: "user", text: "<turn>\n{{message}}\n</turn>" },
    ],
  });

  test("no memory macro, no memory read", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("nothing here"));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(0);
  });

  test("the macro is what turns it back on", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("{{memories}}"));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(1);
  });

  test("and a block that carries it but is switched off does not", async () => {
    const off = only("{{memories}}");
    off.blocks[1].on = false;
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], off);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.memoryAsked.length).toBe(0);
  });

  test("the lorebook is read only when a block asks for it", async () => {
    const without = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("nothing here"));
    await without.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(without)).not.toContain("The ferry runs at dusk");

    const withIt = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("{{lore}}"));
    await withIt.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(withIt)).toContain("The ferry runs at dusk");
  });

  test("and so is the chat history", async () => {
    const without = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("nothing here"));
    await without.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(without)).not.toContain("i walk through it");

    const withIt = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], only("{{history}}"));
    await withIt.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(said(withIt)).toContain("i walk through it");
  });
});

// The refine as a swipe beside the reply rather than over it.
//
// Put it back is held in memory and gone on reload, which is the right trade
// for an undo and a poor one for the writing itself. A swipe is Lumiverse's
// own way back: it survives a reload, and the arrows are already on the message.
describe("adding the refine as a swipe", () => {
  const swiped = (): Msg[] => {
    const list = chat() as any[];
    list[2].swipes = ["She stepped through and, suddenly, the cold just hit her."];
    list[2].swipe_id = 0;
    return list as Msg[];
  };
  const patched = (h: any, id: string) =>
    h.sent.length >= 0 ? h.lastPatch(id) : null;

  test("off by default, so the reply is written over", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      {},
      swiped(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const p = patched(h, "m2");
    expect(p.swipes.length).toBe(1);
    expect(p.swipe_id).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("on, it goes in beside the reply and the original stays behind it", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { asSwipe: true },
      swiped(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const p = patched(h, "m2");
    expect(p.swipes.length).toBe(2);
    expect(p.swipes[0]).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(p.swipes[1]).toBe("She stepped through and the cold hit her.");
    expect(p.swipe_id).toBe(1);
  });

  test("putting it back takes the swipe off rather than writing over it", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { asSwipe: true },
      swiped(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    await h.front({ type: "undo_refine", requestId: "u1", chatId: "c1", messageId: "m2" });
    await wait(60);
    const p = patched(h, "m2");
    expect(p.swipes.length).toBe(1);
    expect(p.swipes[0]).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(p.swipe_id).toBe(0);
    const done = h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u1");
    expect(done.ok).toBe(true);
  });

  // Cutting the end off a list somebody has been working in is not an undo.
  test("a swipe added after the refine is not cut off the end", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { asSwipe: true },
      swiped(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const wrote = h.patches.length;
    // A later swipe, so the refine is no longer the last and the message does
    // not hold what it wrote.
    h.addSwipe("m2", "A third one they rolled themselves.");
    await h.front({ type: "undo_refine", requestId: "u1", chatId: "c1", messageId: "m2" });
    await wait(60);
    // Nothing was written at all: the reply moved on, so there is no way back
    // to offer and the row comes off the tab instead.
    expect(h.patches.length).toBe(wrote);
    const done = h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u1");
    expect(done.ok).toBe(false);
    expect(done.gone).toBe(true);
  });

  // A build with no swipes on a message has nothing to add to.
  test("a build without swipes writes over the reply as usual", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>"],
      { asSwipe: true },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });
});

// A cap per reply guards against loops that the content mark cannot see, such
// as another extension rewriting the text.
describe("the ceiling on one reply", () => {
  test("the automatic pass stops after twelve, and says so", async () => {
    const h = await armed(new Array(20).fill("").map((_, i) => "<REFINED>Rewrite number " + i + ", which is long enough to keep.</REFINED>"));
    for (let i = 0; i < 16; i++) {
      // Each arrival is new writing, so nothing else would stop it.
      h.edit("m2", "A fresh reply, number " + i + ", long enough to be refined.");
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g" + i });
      await wait(30);
    }
    expect(h.asked.length).toBe(12);
    expect(h.stood().join(" ")).toMatch(/refined 12 times already/i);
  });

  test("but pressing the button still refines it", async () => {
    const h = await armed(new Array(20).fill("").map((_, i) => "<REFINED>Rewrite number " + i + ", which is long enough to keep.</REFINED>"));
    for (let i = 0; i < 14; i++) {
      h.edit("m2", "A fresh reply, number " + i + ", long enough to be refined.");
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g" + i });
      await wait(30);
    }
    const wasAsked = h.asked.length;
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(wasAsked + 1);
  });
});

// A selection is made in rendered markdown and written back into the raw
// source, leaving the rest untouched.
describe("refining what you selected", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];

  // ahead is the text in front of the selection, which is what the panel sends:
  // the backend counts through it to work out which of several identical runs was
  // picked. Driving it the way the panel does is the point, so a check cannot
  // pass on a path nothing uses.
  const ask = (h: any, picked: string, ahead = "") =>
    h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m2", picked: picked, ahead: ahead });

  // Lumiverse draws some markup differently from how it is stored: a tag is
  // drawn and not shown, &amp; shows as &, a link shows its text, a backslash
  // before a star shows the star. A selection is made in what is shown, so
  // each of these has to be read through or the selection is never found.
  test("a selection is found across HTML tags, entities, links, escapes and strikethrough", async () => {
    const cases: Array<[string, string, string]> = [
      ["Salt &amp; pepper went on the eggs, and then the toast.", "Salt & pepper went on", "[[AR1]]"],
      ["He said \\*nothing\\* at all to the guard that night.", "He said *nothing* at all", ""],
      ["Go to [the side door](x) now and wait there for me.", "Go to the side door now", "[[AR1]]"],
      ["The ~~old~~ new lock held fast against her key.", "The old new lock held", ""],
      ["She paused.<br>Then she left the yard for good.", "She paused. Then she left", "[[AR1]]"],
      ['<span style="color:red">red words</span> after that line here.', "red words after", "[[AR1]][[AR2]]"],
      ["She was <b>very</b> tired by the end of the walk.", "She was very tired", ""],
    ];
    for (const [body, picked, keep] of cases) {
      const h = await armed(["<REFINED>Kept " + keep + " here.</REFINED>"], {}, reply(body));
      await ask(h, picked);
      await wait(60);
      const said = (h.sent.filter((m: any) => m.type === "refine_result").pop() || {}).why;
      expect([body, said]).toEqual([body, ""]);
      expect(h.writes.length).toBe(1);
    }
  });

  // Speech in its own color, the way a model or a preset often writes it.
  const colored = 'Mara wiped the counter. <font color="#c9a227">"Sit down, the soup is nearly ready."</font> Then she turned the flame low.';

  test("a selection inside colored speech leaves the color tags where they are", async () => {
    const h = await armed(["<REFINED>the soup needs one more minute</REFINED>"], {}, reply(colored));
    await ask(h, "the soup is nearly ready");
    await wait(60);
    expect(h.writes[0].content).toBe(
      'Mara wiped the counter. <font color="#c9a227">"Sit down, the soup needs one more minute."</font> Then she turned the flame low.',
    );
  });

  test("a selection from colored speech into the narration takes the whole color pair", async () => {
    const h = await armed(['<REFINED>[[AR1]]"Sit, it is nearly done."[[AR2]] She lowered the flame.</REFINED>'], {}, reply(colored));
    await ask(h, 'nearly ready." Then she turned the flame low.');
    await wait(60);
    const out = h.writes[0].content;
    expect(out).toBe('Mara wiped the counter. <font color="#c9a227">"Sit, it is nearly done."</font> She lowered the flame.');
    expect(out.split("<font").length).toBe(out.split("</font>").length);
  });

  // Lumiverse draws every curly quote and apostrophe as a straight one. A
  // refine model often writes curly ones, so after a refine the screen shows '
  // where the reply holds ’, and the selection holds what the screen shows.
  test("a selection with straight quotes is found in a reply that holds curly ones", async () => {
    const body = "Tamsin’s hands went still. “Not yet,” she said, and looked at the door.";
    const h = await armed(["<REFINED>Tamsin’s hands stopped.</REFINED>"], {}, reply(body));
    await ask(h, "Tamsin's hands went still.");
    await wait(60);
    const said = (h.sent.filter((m: any) => m.type === "refine_result").pop() || {}).why;
    expect(said).toBe("");
    expect(h.body("m2")).toBe("Tamsin’s hands stopped. “Not yet,” she said, and looked at the door.");
  });

  test("and speech in curly quotes is found from straight ones, with the quotes kept", async () => {
    const body = "Tamsin’s hands went still. “Not yet,” she said, and looked at the door.";
    const h = await armed(["<REFINED>“Wait,” she said</REFINED>"], {}, reply(body));
    await ask(h, '"Not yet," she said', "Tamsin's hands went still. ");
    await wait(60);
    expect(h.body("m2")).toBe("Tamsin’s hands went still. “Wait,” she said, and looked at the door.");
  });

  test("a phrase used twice is still told apart when the quotes differ", async () => {
    const body = "She’s late. He waited. She’s late, he said again.";
    const h = await armed(["<REFINED>She is late</REFINED>"], {}, reply(body));
    await ask(h, "She's late", "She's late. He waited. ");
    await wait(60);
    expect(h.body("m2")).toBe("She’s late. He waited. She is late, he said again.");
  });

  test("a selection ending on &amp; takes the whole of it", async () => {
    const h = await armed(["<REFINED>Salt and [[AR1]]</REFINED>"], {}, reply("Salt &amp; pepper went on the eggs."));
    await ask(h, "Salt &");
    await wait(60);
    expect(h.writes[0].content).toBe("Salt and &amp; pepper went on the eggs.");
  });

  test("a selection starting on an escaped star takes its backslash with it", async () => {
    const h = await armed(["<REFINED>*none*</REFINED>"], {}, reply("He said \\*nothing\\* at all."));
    await ask(h, "*nothing*");
    await wait(60);
    expect(h.writes[0].content).toBe("He said *none* at all.");
  });

  test("a selection starting inside a tag and ending after it takes the pair", async () => {
    const body = "She was <b>very tired</b> by the end of the walk.";
    const h = await armed(["<REFINED>exhausted when the walk ended</REFINED>"], {}, reply(body));
    await ask(h, "tired by the end of the walk");
    await wait(60);
    const out = h.writes[0].content;
    expect(out.split("<b>").length).toBe(out.split("</b>").length);
  });

  // Lumiverse reads a tag name as a letter, then letters, digits, "_", ":"
  // or "-", so a tag such as <ward_log> is drawn and not shown.
  test("a selection across a tag with _ in its name is found, and takes the pair", async () => {
    const body = "She was <ward_log>very tired</ward_log> by the end of the walk.";
    const h = await armed(["<REFINED>[[AR1]]worn out[[AR2]] when the walk ended</REFINED>"], {}, reply(body));
    await ask(h, "tired by the end of the walk");
    await wait(60);
    expect(h.body("m2")).toBe("She was <ward_log>worn out</ward_log> when the walk ended.");
  });

  test("a selection starting inside a link's text takes the whole link", async () => {
    const body = "Go to [the side door](x) now and wait there.";
    const h = await armed(["<REFINED>Go round the back</REFINED>"], { protectOn: false }, reply(body));
    await ask(h, "side door now");
    await wait(60);
    const out = h.writes[0].content;
    expect(out).not.toContain("](x)");
    expect(out).not.toContain("[the");
  });

  // A preamble set above the rewrite on its own line, worded after the part
  // that was picked, is caught like the phrases the check has always known.
  // Each line it catches has a close one beside it that it must not.
  test("a preamble above a rewritten selection is caught, however it is worded", async () => {
    const answers = [
      "Here's the marked part, rewritten:\n\nThe lock was new.",
      "Revised selection:\n\nThe lock was new.",
      "Okay, here is the edit.\n\nThe lock was new.",
      "Rewritten:\nThe lock was new.",
      "Here's a tighter version:\n\nThe lock was new.",
      "**Revised passage:**\n\nThe lock was new.",
      "Here is the revised passage:\n\nThe lock was new."
    ];
    for (const answer of answers) {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], {}, reply("She set the crate down. The lock had been changed again. Nobody was in."));
      await ask(h, "The lock had been changed again.");
      await wait(60);
      const why = (h.sent.filter((m: any) => m.type === "refine_result").pop() || {}).why;
      expect([answer, h.writes.length, why]).toEqual([answer, 0, "the model wrote about the edit instead of making it"]);
    }
  });

  test("a first line that is the passage's own, or plain prose, is not a preamble", async () => {
    const pairs: Array<[string, string]> = [
      [
            "He counted what was left:\nthe lock, the key, the crate.",
            "He counted what remained:\nthe key, the crate, the lock."
      ],
      [
            "Part two, the revised plan:\nThe lock had been changed again.",
            "Part two, the revised plan:\nThe lock was new."
      ],
      [
            "Sure, the lock had been changed again.",
            "Sure, the lock was new now."
      ],
      [
            "She edited the letter twice.\nThe lock had been changed again.",
            "She edited the letter twice.\nThe lock was new."
      ]
    ];
    for (const [picked, answer] of pairs) {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], {}, reply("Wren stood at the gate. " + picked + " Then she left."));
      await ask(h, picked);
      await wait(60);
      const why = (h.sent.filter((m: any) => m.type === "refine_result").pop() || {}).why;
      expect([answer, why]).toEqual([answer, ""]);
      expect(h.writes.length).toBe(1);
    }
  });

  // The rewrite, then a line offering another version, then the rewrite again.
  // Only the first version is saved. The offer and what follows it go to the
  // notes. Each line it catches has a close one beside it that it must not.
  test("an offer of another version after the rewrite is cut off, and the first version is saved", async () => {
    const answers = [
      "The lock was new.\n\nIf you would like a second version, here it is:\n\nThe lock had been swapped.",
      "The lock was new.\n\nAlternatively:\n\nThe lock had been swapped.",
      "The lock was new.\n\n---\n\nHere's another take that keeps the rhythm:\n\nThe lock had been swapped.",
      "The lock was new.\n\nWould you like a version that is shorter?",
      "The lock was new.\n\n**Option 2:** The lock had been swapped."
    ];
    for (const answer of answers) {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], {}, reply("She set the crate down. The lock had been changed again. Nobody was in."));
      await ask(h, "The lock had been changed again.");
      await wait(60);
      expect([answer, h.writes.length && h.writes[0].content]).toEqual([answer, "She set the crate down. The lock was new. Nobody was in."]);
      const notes = h.sent.filter((m: any) => m.type === "refine_notes" || m.type === "refine_result").map((m: any) => m.notes || "").join(" ");
      expect(notes).toContain(answer.split("\n").filter(Boolean).pop());
    }
  });

  test("a line like that inside the story is kept", async () => {
    const pairs: Array<[string, string]> = [
      [
            "Alternatively, she could climb the fence.",
            "The lock was new.\n\nAlternatively, she could climb over the fence."
      ],
      [
            "\"Would you like another key?\" he asked.",
            "The lock was new.\n\n\"Would you like a different key?\" he asked."
      ]
    ];
    for (const [extra, answer] of pairs) {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], {}, reply("The lock had been changed again.\n\n" + extra));
      await ask(h, "The lock had been changed again.\n\n" + extra);
      await wait(60);
      expect([answer, h.writes.length && h.writes[0].content]).toEqual([answer, answer]);
    }
  });

  test("only the part picked is sent to the model", async () => {
    const body = "She set the crate down. The lock had been changed again. Nobody was in.";
    const h = await armed(["<REFINED>The lock was new.</REFINED>"], {}, reply(body));
    await ask(h, "The lock had been changed again.");
    await wait(60);
    expect(h.asked.length).toBe(1);
    const sent = JSON.stringify(h.asked[0].messages || []);
    expect(sent).toContain("The lock had been changed again.");
    // The sentences either side of it were never sent.
    expect(sent).not.toContain("She set the crate down");
    expect(sent).not.toContain("Nobody was in");
  });

  test("and the rest of the reply is left exactly as it was", async () => {
    const body = "She set the crate down. The lock had been changed again. Nobody was in.";
    const h = await armed(["<REFINED>Somebody had changed the lock again.</REFINED>"], {}, reply(body));
    await ask(h, "The lock had been changed again.");
    await wait(60);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe("She set the crate down. Somebody had changed the lock again. Nobody was in.");
  });

  test("a selection inside italics does not leave a marker stranded", async () => {
    // The markers are not in the rendered text, so they cannot be in what was
    // picked. The span has to grow to cover the pair or the rest of the reply
    // turns italic.
    const body = "He shrugged. *She had said the same on the ferry.* Nobody answered.";
    const h = await armed(["<REFINED>She had said that same thing on the boat.</REFINED>"], {}, reply(body));
    await ask(h, "She had said the same on the ferry.");
    await wait(60);
    const out = h.writes[0].content;
    expect((out.split("*").length - 1) % 2).toBe(0);
    expect(out).toBe("He shrugged. *She had said that same thing on the boat.* Nobody answered.");
  });

  test("a selection running out of italics into plain text takes the whole run", async () => {
    const body = "*Not tonight,* she said, and put the lid back on the pot.";
    const h = await armed(["<REFINED>She said no and closed the pot.</REFINED>"], {}, reply(body));
    await ask(h, "Not tonight, she said");
    await wait(60);
    const out = h.writes[0].content;
    expect((out.split("*").length - 1) % 2).toBe(0);
    expect(out).toBe("She said no and closed the pot., and put the lid back on the pot.");
  });

  test("the same phrase twice refines the one you picked", async () => {
    const body = "He said it was fine. Later he said it was fine again, with less conviction.";
    const h = await armed(["<REFINED>it was not fine</REFINED>"], {}, reply(body));
    await ask(h, "it was fine", "He said it was fine. Later he said ");
    await wait(60);
    expect(h.writes[0].content).toBe("He said it was fine. Later he said it was not fine again, with less conviction.");
  });

  test("a selection that is not in the reply any more sends nothing", async () => {
    const body = "She counted the jars on the shelf and came up short.";
    const h = await armed(["<REFINED>never asked for</REFINED>"], {}, reply(body));
    await ask(h, "a sentence that was never in this reply");
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.writes.length).toBe(0);
    expect(h.sent.map((x: any) => String(x.why || "")).join(" ")).toMatch(/not in that reply any more/i);
  });

  test("an empty selection is not a refine of the whole reply by accident", async () => {
    const body = "She counted the jars on the shelf and came up short.";
    const h = await armed(["<REFINED>A whole new reply nobody asked for.</REFINED>"], {}, reply(body));
    await ask(h, "   ");
    await wait(60);
    // Nothing picked means the pass has nothing to act on, so the reply is not
    // rewritten end to end.
    expect(h.writes.length).toBe(0);
  });

  test("{{whole_reply}} carries the reply with the picked part marked", async () => {
    const body = "She set the crate down. The lock had been changed. Nobody was in.";
    const blocks = PROMPT.concat([
      { id: "around", name: "Around it", on: true, role: "system", text: "<around>\n{{whole_reply}}\n</around>" },
    ]);
    const h = await armed(["<REFINED>The lock was new.</REFINED>"], { blocks: blocks }, reply(body));
    await ask(h, "The lock had been changed.");
    await wait(60);
    const sent = JSON.stringify(h.asked[0].messages || []);
    expect(sent).toContain("<<<The lock had been changed.>>>");
    expect(sent).toContain("She set the crate down.");
  });

  test("and that block is left out of an ordinary refine", async () => {
    const blocks = PROMPT.concat([
      { id: "around", name: "Around it", on: true, role: "system", text: "<around>\n{{whole_reply}}\n</around>" },
    ]);
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { blocks: blocks });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(JSON.stringify(h.asked[0].messages || [])).not.toContain("<around>");
  });
});

// A selection must follow the whole-message rules: your messages use their own
// prompts, the greeting is refused, and neither is automatic.
describe("selecting inside your own message", () => {
  const mine = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: text },
    { id: "m2", role: "assistant", content: "She did not answer for a while." },
  ];

  const ask = (h: any, id: string, picked: string, ahead = "") =>
    h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: id, picked: picked, ahead: ahead });

  test("it is refined, and only the part picked", async () => {
    const h = await armed(
      ["<REFINED>I push the gate open with my shoulder.</REFINED>"],
      {},
      mine("i go in through the gate. then i look around the yard."),
    );
    await ask(h, "m1", "i go in through the gate.");
    await wait(60);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe("I push the gate open with my shoulder. then i look around the yard.");
  });

  test("and it is built from the prompt for your messages, not the one for replies", async () => {
    // Two lists, each carrying a line the other does not, so which one was sent
    // is readable off the request rather than inferred from a call happening.
    const forReplies = PROMPT.concat([
      { id: "which", name: "Which list", on: true, role: "system", text: "<list>\nTHE REPLIES LIST\n</list>" },
    ]);
    const forMine = PROMPT.concat([
      { id: "which", name: "Which list", on: true, role: "system", text: "<list>\nTHE MY MESSAGES LIST\n</list>" },
    ]);
    const h = await armed(
      ["<REFINED>I push the gate open with my shoulder.</REFINED>"],
      { blocks: forReplies, userBlocks: forMine },
      mine("i go in through the gate. then i look around the yard."),
    );
    await ask(h, "m1", "i go in through the gate.");
    await wait(60);
    expect(h.asked.length).toBe(1);
    const sent = JSON.stringify(h.asked[0].messages || []);
    expect(sent).toContain("THE MY MESSAGES LIST");
    expect(sent).not.toContain("THE REPLIES LIST");
  });

  test("and a selection in a reply still uses the replies list", async () => {
    const forReplies = PROMPT.concat([
      { id: "which", name: "Which list", on: true, role: "system", text: "<list>\nTHE REPLIES LIST\n</list>" },
    ]);
    const forMine = PROMPT.concat([
      { id: "which", name: "Which list", on: true, role: "system", text: "<list>\nTHE MY MESSAGES LIST\n</list>" },
    ]);
    const h = await armed(
      ["<REFINED>She said nothing for a long while afterward.</REFINED>"],
      { blocks: forReplies, userBlocks: forMine },
      mine("i go in through the gate."),
    );
    await ask(h, "m2", "She did not answer for a while.");
    await wait(60);
    const sent = JSON.stringify(h.asked[0].messages || []);
    expect(sent).toContain("THE REPLIES LIST");
    expect(sent).not.toContain("THE MY MESSAGES LIST");
  });

  test("the greeting is refused, the same as it is for a whole message", async () => {
    const h = await armed(
      ["<REFINED>A rewrite of writing a person did, which must never be saved.</REFINED>"],
      {},
      mine("i go in through the gate."),
    );
    await ask(h, "m0", "The yard gate was already open");
    await wait(60);
    expect(h.writes.length).toBe(0);
    expect(h.asked.length).toBe(0);
  });
});

// The panel sends the text in front of what was picked rather than a count it
// worked out itself, so the counting and the finding use one set of rules.
describe("which of several identical runs was picked", () => {
  const twice = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];
  const body = "He said it was fine. Later he said it was fine again, with less conviction.";

  const ask = (h: any, picked: string, ahead: string) =>
    h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m2", picked: picked, ahead: ahead });

  test("nothing in front of it means the first one", async () => {
    const h = await armed(["<REFINED>it was not fine at all</REFINED>"], {}, twice(body));
    await ask(h, "it was fine", "He said ");
    await wait(60);
    expect(h.writes[0].content).toBe("He said it was not fine at all. Later he said it was fine again, with less conviction.");
  });

  test("one in front of it means the second one", async () => {
    const h = await armed(["<REFINED>it was not fine at all</REFINED>"], {}, twice(body));
    await ask(h, "it was fine", "He said it was fine. Later he said ");
    await wait(60);
    expect(h.writes[0].content).toBe("He said it was fine. Later he said it was not fine at all again, with less conviction.");
  });

  test("the count survives whitespace coming back differently", async () => {
    // A DOM range joins paragraphs with one newline where the source has a
    // blank line, so the text in front arrives flattened differently than it is
    // stored. Counting has to read through that the same way finding does.
    const split = "He said it was fine.\n\nLater he said it was fine again, with less conviction.";
    const h = await armed(["<REFINED>it was not fine at all</REFINED>"], {}, twice(split));
    await ask(h, "it was fine", "He said it was fine.\nLater he said ");
    await wait(60);
    expect(h.writes[0].content).toBe("He said it was fine.\n\nLater he said it was not fine at all again, with less conviction.");
  });
});

// A share of a short passage is a handful of characters, so the length limits
// carry a floor in characters as well. These two pin both halves of that: a
// short passage has room to come back longer, and a whole reply losing most of
// its writing is still refused.
describe("the length limits on a short passage", () => {
  const one = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];

  test("a few words may come back as a few more", async () => {
    // Eleven characters becoming twenty-six is 136% longer, which the share on
    // its own refuses at any setting anybody would pick.
    const h = await armed(
      ["<REFINED>it seemed all right to him</REFINED>"],
      {},
      one("He said it was fine and went back to the crates."),
    );
    await h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m2", picked: "it was fine", ahead: "He said " });
    await wait(60);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe("He said it seemed all right to him and went back to the crates.");
  });

  test("but a whole reply losing most of its writing is still turned down", async () => {
    const whole = "She set the crate down on the step, straightened up, and tried the handle twice.";
    const h = await armed(["<REFINED>She tried it.</REFINED>"], {}, one(whole));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    expect(h.body("m2")).toBe(whole);
  });
});

// An underscore with a word character either side of it is not emphasis, so it
// is drawn as typed and is part of what a reader selects. Taking it out when
// reading the source would make any selection over snake_case unfindable.
describe("text that looks like markup and is not", () => {
  const one = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];
  const ask = (h: any, picked: string, ahead = "") =>
    h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m2", picked: picked, ahead: ahead });

  test("a selection over an underscored name is found", async () => {
    const body = "The file was called my_long_name and nobody ever renamed it.";
    const h = await armed(["<REFINED>nobody renamed it afterward</REFINED>"], {}, one(body));
    await ask(h, "and nobody ever renamed it", "The file was called my_long_name ");
    await wait(60);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe("The file was called my_long_name nobody renamed it afterward.");
  });

  test("and the name itself comes through the rewrite unchanged", async () => {
    const body = "The file was called my_long_name and nobody ever renamed it.";
    const h = await armed(["<REFINED>a file named my_long_name sat there</REFINED>"], {}, one(body));
    await ask(h, "The file was called my_long_name", "");
    await wait(60);
    expect(h.writes[0].content).toContain("my_long_name");
  });

  test("real underscore emphasis is still styling, not text", async () => {
    const body = "He called it _a waste of good timber_ and walked off.";
    const h = await armed(["<REFINED>He said it wasted decent wood</REFINED>"], {}, one(body));
    // The markers are not on screen, so they cannot be in what was picked.
    await ask(h, "He called it a waste of good timber", "");
    await wait(60);
    expect(h.writes.length).toBe(1);
    expect((h.writes[0].content.split("_").length - 1) % 2).toBe(0);
  });
});

// Phrases this chat has worn out.
//
// A refine judges one reply at a time, so a phrase reads as fine every time it
// is met. These drive the macro through a real refine, because what matters is
// what reaches the model rather than what a counting function returns.
describe("phrases this chat has worn out", () => {
  const WORN_BLOCK = { id: "worn", name: "Worn out", on: true, role: "system", text: "<worn_out>\n{{overused}}\n</worn_out>" };

  // Only what the macro filled in. The chat history block carries the replies
  // themselves, so a phrase being repeated is in the request either way: asking
  // whether the whole request mentions it answers a different question.
  const wornSent = (h: any): string => {
    const all = JSON.stringify(h.asked[0].messages);
    const hit = /<worn_out>\\n([\s\S]*?)\\n<\/worn_out>/.exec(all);
    return hit ? hit[1] : "";
  };

  const chatWith = (replies: string[]): Msg[] => {
    const out: Msg[] = [{ id: "m0", role: "assistant", content: "The yard gate stood open." }];
    replies.forEach((text, i) => {
      out.push({ id: "u" + i, role: "user", content: "i keep going" });
      out.push({ id: "a" + i, role: "assistant", content: text });
    });
    return out;
  };

  const habit = [
    "A shiver ran down her spine as the lamp guttered out.",
    "She pushed the door wider. A shiver ran down her spine.",
    "The cold found the gap in the frame, and a shiver ran down her spine again.",
    "She set the lamp on the sill and waited for the wind to drop.",
  ];

  test("a phrase in several replies reaches the model", async () => {
    const h = await armed(
      ["<REFINED>She set the lamp down and waited for the wind to drop at last.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(habit),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(wornSent(h)).toContain("shiver ran down her spine");
  });

  // In a group chat, a phrase holding another member's name repeats because
  // that member is in the scene.
  test("in a group chat, a phrase with another member's name is not called worn", async () => {
    const msgs = chatWith([
      "She turned to Bram and set the lamp on the sill.",
      "The wind dropped. She turned to Bram again.",
      "The cold came back, and she turned to Bram once more.",
      "She waited for the wind to drop.",
    ]);
    (msgs[2] as any).name = "Wren";
    (msgs[4] as any).name = "Bram";
    const h = await armed(
      ["<REFINED>She waited for the wind to drop at last.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      msgs,
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(wornSent(h)).not.toMatch(/bram/i);
  });

  // The preview leaves out a block that comes out empty, so it says why Worn
  // Out is not there.
  const wornWhy = async (over: any, msgs: Msg[], messageId: string) => {
    const h = await armed([], { blocks: PROMPT.concat([WORN_BLOCK]), ...over }, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId });
    await wait(60);
    return h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
  };

  test("the preview says Worn Out is left out while the setting is off", async () => {
    expect((await wornWhy({ wornOn: false }, chatWith(habit), "a3")).wornLeftOut).toBe("off");
  });

  test("the preview says when there are too few replies before this one", async () => {
    expect((await wornWhy({ wornOn: true, wornLeast: 3 }, chatWith(habit), "a0")).wornLeftOut).toBe("few");
  });

  test("the preview says when nothing has repeated yet", async () => {
    const plain = ["The tide came in over the flats.", "Gulls argued on the harbor wall.", "A cart rattled past the inn.", "Rain started before noon."];
    expect((await wornWhy({ wornOn: true, wornLeast: 3 }, chatWith(plain), "a3")).wornLeftOut).toBe("none");
  });

  test("and says nothing when Worn Out has phrases in it", async () => {
    const got = await wornWhy({ wornOn: true, wornLeast: 3 }, chatWith(habit), "a3");
    expect(got.wornLeftOut).toBe("");
    expect(JSON.stringify(got.messages)).toContain("shiver ran down her spine");
  });

  test("a reply hidden from the prompt is not counted", async () => {
    const msgs: any[] = chatWith(habit);
    msgs.find((m: any) => m.id === "a1").extra = { hidden: true };
    const h = await armed(
      ["<REFINED>She set the lamp down and waited for the wind to drop at last.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      msgs,
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(wornSent(h)).not.toContain("shiver ran down her spine");
  });

  // Color tags are formatting. Their quote marks also read as a line of speech
  // opening and closing, which let a spoken line through as narration.
  test("color tags and the words around them are not counted as a phrase", async () => {
    const colored = [
      '<font color="#aa8844">"Mind the step."</font> Rook said, and lifted the lantern.',
      '<font color="#aa8844">"Nearly there."</font> Rook said, and lifted the lantern.',
      '<font color="#aa8844">"Hold the rope."</font> Rook said, and lifted the lantern.',
      "The rope held, and the boat came in against the dock.",
    ];
    const h = await armed(
      ["<REFINED>The rope held and the boat came in.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(colored),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    const sent = wornSent(h);
    expect(sent).not.toContain("font");
    expect(sent).not.toContain("color");
    expect(sent).not.toContain("mind the step");
    // The narration still counts, so the check is not passing on an empty list.
    expect(sent).toContain("and lifted the lantern");
  });

  // Trackers print the same labels in every reply. They are a format the card
  // asked for, not the writing repeating itself.
  test("trackers and status lines are not counted as a phrase", async () => {
    const tracked = (line: string) =>
      line + "\n\n**Location:** the east dock at low tide\nMood: tense and watchful\n" +
      "HP 10/10 | Stamina 8/10 | Coins 12\n[Time: late evening | Weather: fog over the water]\n【Quest: find the lost ledger】";
    const replies = [
      tracked("Rook tied off the rope and lifted the lantern."),
      tracked("The fog rolled in, and Rook lifted the lantern."),
      tracked("A gull cried once, and Rook lifted the lantern."),
      "The rope held, and the boat came in against the dock.",
    ];
    const h = await armed(
      ["<REFINED>The rope held and the boat came in.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    const sent = wornSent(h);
    for (const bit of ["east dock", "tense and watchful", "stamina", "late evening", "fog over the water", "lost ledger"])
      expect({ bit, found: sent.includes(bit) }).toEqual({ bit, found: false });
    // The prose around the trackers still counts.
    expect(sent).toContain("lifted the lantern");
  });

  // Letters in any alphabet are word characters. Only a to z were, so an
  // accented word was cut in pieces and a chat in Russian was never counted.
  test("accented words are counted whole, and so are other alphabets", async () => {
    const french = [
      "Elle a posé la lanterne sur le quai désert.",
      "Le vent tomba, et elle a posé la lanterne sur le quai désert.",
      "Plus tard, elle a posé la lanterne sur le quai désert encore.",
      "La corde tint bon.",
    ];
    const h = await armed(
      ["<REFINED>La corde tint.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(french),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(wornSent(h)).toContain("la lanterne sur le quai désert");

    const russian = [
      "Она поставила фонарь на пустой причал.",
      "Ветер стих, и она поставила фонарь на пустой причал.",
      "Позже она поставила фонарь на пустой причал снова.",
      "Верёвка выдержала.",
    ];
    const r = await armed(
      ["<REFINED>Верёвка выдержала.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(russian),
    );
    await r.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(wornSent(r)).toContain("поставила фонарь на пустой причал");
  });

  test("a reply's own thinking is not counted", async () => {
    const thinking = [
      "<think>keep the lamp in view the whole time</think>She walked on.",
      "<think>keep the lamp in view the whole time</think>She stopped at the gate.",
      "<think>keep the lamp in view the whole time</think>She looked back once.",
      "The rope held, and the boat came in against the dock.",
    ];
    const h = await armed(
      ["<REFINED>The rope held and the boat came in.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(thinking),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(wornSent(h)).not.toContain("lamp in view");
  });

  test("and the block is left out entirely with the setting off", async () => {
    const h = await armed(
      ["<REFINED>She set the lamp down and waited for the wind to drop at last.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: false },
      chatWith(habit),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(JSON.stringify(h.asked[0].messages)).not.toContain("<worn_out>");
  });

  test("a phrase listed as fine is never reported", async () => {
    const h = await armed(
      ["<REFINED>She set the lamp down and waited for the wind to drop at last.</REFINED>"],
      {
        blocks: PROMPT.concat([WORN_BLOCK]),
        wornOn: true,
        wornLeast: 3,
        wornFine: ["a shiver ran down her spine"],
      },
      chatWith(habit),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(wornSent(h)).not.toContain("shiver ran down her spine");
  });

  test("nothing repeated means the block is left out rather than sent empty", async () => {
    const varied = [
      "The kettle screamed and she took it off the ring.",
      "Outside, somebody was dragging a bin across gravel.",
      "She counted the jars on the shelf and came up two short.",
      "The gutter had come away from the brick at one end.",
    ];
    const h = await armed(
      ["<REFINED>The gutter hung loose from the brick at one end of the roof.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      chatWith(varied),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(JSON.stringify(h.asked[0].messages)).not.toContain("<worn_out>");
  });

  test("no block asking for it means none of it is sent", async () => {
    // The same rule the other three macros follow: what a block nobody sends
    // wants is nothing, so the counting is never done either.
    const h = await armed(
      ["<REFINED>She set the lamp down and waited for the wind to drop at last.</REFINED>"],
      { blocks: PROMPT, wornOn: true, wornLeast: 3 },
      chatWith(habit),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(JSON.stringify(h.asked[0].messages)).not.toContain("<worn_out>");
  });

  test("your own messages are not counted, since they are not the model's habit", async () => {
    // Enough of them to clear the threshold on their own, or the check would
    // pass because there were too few rather than because they were skipped.
    const msgs = chatWith([
      "The kettle screamed and she took it off the ring.",
      "Outside, somebody dragged a bin across the gravel.",
      "She counted the jars and came up two short.",
      "The gutter had come away from the brick at one end.",
    ]);
    let mine = 0;
    for (const m of msgs)
      if (m.role === "user") {
        m.content = "a shiver ran down her spine";
        mine++;
      }
    expect(mine).toBeGreaterThanOrEqual(3);
    const h = await armed(
      ["<REFINED>The gutter hung loose from the brick at one end of the roof.</REFINED>"],
      { blocks: PROMPT.concat([WORN_BLOCK]), wornOn: true, wornLeast: 3 },
      msgs,
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(60);
    expect(wornSent(h)).not.toContain("shiver");
  });
});

// Several passes, each handed what the one before it wrote.
//
// One pass is the default and goes down the same path, built from the list on the
// Prompt tab under its own name, so the two cannot drift apart.
describe("a chain of passes", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate stood open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];

  // Each pass carries a line naming itself, so which prompt ran is readable off
  // the request rather than inferred from the number of calls.
  const pass = (name: string, mark: string) => ({
    name: name,
    on: true,
    blocks: [
      { id: "which", name: "Which", on: true, role: "system", text: "<pass>\n" + mark + "\n</pass>" },
      { id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" },
    ],
  });

  const two = [pass("Cut the filler", "PASS ONE"), pass("Fix the rhythm", "PASS TWO")];
  const body = "She stepped through the gate and, suddenly, the cold just hit her hard.";

  // A panel back from the background asks what it missed.
  test("run_check says nothing is running, and holds the result it may have missed", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her at once.</REFINED>"], {}, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "run_check", requestId: "k" });
    await wait(20);
    const got = h.sent.find((m: any) => m.type === "run_check" && m.requestId === "k");
    expect(got.running).toBe(false);
    expect(typeof got.now).toBe("number");
    expect(got.ended.some((e: any) => e.msg.type === "refine_result" && e.msg.requestId === "r")).toBe(true);
  });

  // The panel checks on a run now and then, and must not take a message twice.
  test("each message that ends a run carries its own mark, the same one run_check holds", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her at once.</REFINED>", "<REFINED>She went through and the cold met her.</REFINED>"], {}, reply(body));
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "run_check", requestId: "k" });
    await wait(20);
    const one = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r1");
    const two = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r2");
    expect(typeof one.endMark).toBe("string");
    expect(one.endMark).not.toBe(two.endMark);
    const got = h.sent.find((m: any) => m.type === "run_check" && m.requestId === "k");
    const kept = got.ended.find((e: any) => e.msg.requestId === "r1");
    expect(kept.msg.endMark).toBe(one.endMark);
  });

  // The automatic pass leaving a reply alone also ends the run the panel
  // shows, so it is kept for a panel that missed it.
  test("a reply the automatic pass left alone is kept for run_check", async () => {
    const h = await armed(["She stepped through and the cold hit her."]);
    await h.front({ type: "retry_judging", chatId: "c1" });
    const ending = h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(40);
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.front({ type: "retry_judged", chatId: "c1" });
    await ending;
    await wait(60);
    await h.front({ type: "run_check", requestId: "k" });
    await wait(20);
    const got = h.sent.find((m: any) => m.type === "run_check" && m.requestId === "k");
    expect(got.ended.some((e: any) => e.msg.type === "refine_stood_down")).toBe(true);
  });

  // Refine with a preset: the preset travels with the request, and runs once
  // in place of the prompt on the Prompt tab and of the list of passes.
  const answer = "<REFINED>She stepped through and the cold hit her at once.</REFINED>";
  const picked = (over: any = {}) => ({ ...pass("Only the weather", "PICKED PRESET"), model: null, reads: {}, ...over });

  test("a preset picked for one refine is the only prompt sent, and once", async () => {
    const h = await armed([answer, answer, answer], { passMode: "many", passes: two, refineAgain: true }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", preset: picked() });
    await wait(80);
    expect(h.asked.length).toBe(1);
    expect(JSON.stringify(h.asked[0].messages)).toContain("PICKED PRESET");
    expect(JSON.stringify(h.asked[0].messages)).not.toContain("PASS ONE");
    // The refine after it is back to the passes.
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(JSON.stringify(h.asked[1].messages)).toContain("PASS ONE");
  });

  test("it runs on the model setup sent with it", async () => {
    const model = { setup: "Small one", connectionId: "conn-small", thinkingMode: "off", samplers: { temperature: 0.3 } };
    const h = await armed([answer], { connectionId: "conn-main" }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", preset: picked({ model }) });
    await wait(80);
    expect(h.asked[0].connection_id).toBe("conn-small");
    expect(h.asked[0].parameters).toMatchObject({ temperature: 0.3 });
  });

  test("it reads as much of the chat as the preset says", async () => {
    const withHistory = (reads: any) => {
      const one = picked({ reads });
      one.blocks = [{ id: "before", name: "Before", on: true, role: "system", text: "<before>{{history}}</before>" }, ...one.blocks];
      return one;
    };
    const told = async (reads: any) => {
      const h = await armed([answer], { contextMessages: 4 }, chat());
      await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", preset: withHistory(reads) });
      await wait(80);
      return JSON.stringify(h.asked[0].messages);
    };
    expect(await told({})).toContain("<before>");
    // None, so the block with nothing to hold is left out.
    expect(await told({ messages: 0 })).not.toContain("<before>");
  });

  test("a reply that still holds its refine is refined again with a preset", async () => {
    const h = await armed([answer, "<REFINED>She stepped through, and the cold took her breath.</REFINED>"], { refineAgain: false }, reply(body));
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    await h.front({ type: "refine_now", requestId: "r3", chatId: "c1", messageId: "m2", preset: picked() });
    await wait(80);
    expect(h.asked.length).toBe(2);
  });

  test("a preset that never shows the message is refused, and nothing is sent", async () => {
    const h = await armed([answer], {}, reply(body));
    const one = picked();
    one.blocks = one.blocks.slice(0, 1);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", preset: one });
    await wait(80);
    expect(h.asked.length).toBe(0);
    expect(h.sent.find((m: any) => m.type === "refine_result").why).toContain("{{message}}");
  });

  test("an instruction the preset has no block for is refused, naming the preset", async () => {
    const h = await armed([answer], {}, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "Keep the lamp unlit.", preset: picked() });
    await wait(80);
    expect(h.asked.length).toBe(0);
    expect(h.sent.find((m: any) => m.type === "refine_result").why).toContain("the preset Only the weather");
  });

  test("one pass is still one call, with the setting off", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her at once.</REFINED>"], { passMode: "one", passes: two }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
  });

  test("two passes are two calls, in order", async () => {
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold hit her hard.</REFINED>",
        "<REFINED>She stepped through, and the cold took her breath away.</REFINED>",
      ],
      { passMode: "many", passes: two },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(2);
    expect(JSON.stringify(h.asked[0].messages)).toContain("PASS ONE");
    expect(JSON.stringify(h.asked[1].messages)).toContain("PASS TWO");
  });

  test("the second pass is handed what the first one wrote, not the reply", async () => {
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold hit her hard.</REFINED>",
        "<REFINED>She stepped through, and the cold took her breath away.</REFINED>",
      ],
      { passMode: "many", passes: two },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    const second = JSON.stringify(h.asked[1].messages);
    expect(second).toContain("She stepped through the gate and the cold hit her hard.");
    expect(second).not.toContain("suddenly");
  });

  test("and what gets saved is the last pass's answer", async () => {
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold hit her hard.</REFINED>",
        "<REFINED>She stepped through, and the cold took her breath away.</REFINED>",
      ],
      { passMode: "many", passes: two },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe("She stepped through, and the cold took her breath away.");
  });

  test("a refusal in the first pass stops the chain there", async () => {
    const h = await armed(
      ["I cannot rewrite this request.", "<REFINED>A second answer nobody should ever ask for.</REFINED>"],
      { passMode: "many", passes: two },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(0);
  });

  test("a pass with no block carrying the turn is dropped rather than sent", async () => {
    const broken = { name: "Nothing to rewrite", on: true, blocks: [{ id: "a", name: "A", on: true, role: "system", text: "<pass>\nNO TURN HERE\n</pass>" }] };
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her all at once.</REFINED>"],
      { passMode: "many", passes: [broken, pass("Fix the rhythm", "PASS TWO")] },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(JSON.stringify(h.asked[0].messages)).toContain("PASS TWO");
    expect(JSON.stringify(h.asked[0].messages)).not.toContain("NO TURN HERE");
  });

  test("a switched-off pass is skipped", async () => {
    const off = { ...pass("Cut the filler", "PASS ONE"), on: false };
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her all at once.</REFINED>"],
      { passMode: "many", passes: [off, pass("Fix the rhythm", "PASS TWO")] },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(JSON.stringify(h.asked[0].messages)).toContain("PASS TWO");
  });

  test("with the mode on and no usable pass, the prompt tab's list runs instead", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her all at once.</REFINED>"],
      { passMode: "many", passes: [] },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(h.writes.length).toBe(1);
  });

  test("three passes each tightening a little are refused on the total", async () => {
    // No single pass breaks the shrink limit. Together they take the reply to
    // under half, which is exactly what a per-pass check cannot see.
    const long = "She stepped through the gate and, quite suddenly, the cold of the yard just hit her all at once, hard.";
    const three = [pass("One", "P1"), pass("Two", "P2"), pass("Three", "P3")];
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold of the yard hit her all at once.</REFINED>",
        "<REFINED>She stepped through the gate and the cold hit her at once.</REFINED>",
        "<REFINED>She went through, and the cold hit.</REFINED>",
      ],
      { passMode: "many", passes: three, minShrinkPct: 40 },
      reply(long),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(160);
    expect(h.asked.length).toBe(3);
    expect(h.writes.length).toBe(0);
    expect(h.sent.map((x: any) => String(x.why || "")).join(" ")).toMatch(/across all 3 passes/i);
  });
});

// The two blocks added for the new macros start switched on, which is only safe
// because a block whose macros came back empty leaves the prompt. If that ever
// stopped being true, every refine would carry two empty headings.
describe("the built-in prompt carries the new macros", () => {
  const blocks = (DEFAULT_BLOCKS as any[]).map((b) => ({ ...b }));

  test("the built-in prompt has a block for each of them", () => {
    const text = blocks.map((b) => String(b.text || "")).join("\n");
    expect(text).toContain("{{overused}}");
    expect(text).toContain("{{whole_reply}}");
  });

  test("and both are switched on, so turning the setting on is enough", () => {
    for (const id of ["worn", "around"]) {
      const had = blocks.find((b) => b.id === id);
      expect(had).toBeTruthy();
      expect(had.on).toBe(true);
    }
  });

  test("an ordinary refine sends neither of them", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her at once.</REFINED>"], { blocks: blocks });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(60);
    const sent = JSON.stringify(h.asked[0].messages);
    expect(sent).not.toContain("<worn_out>");
    expect(sent).not.toContain("<reply_around_it>");
  });

  test("refining a selection sends the one that has something to say", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The yard gate stood open when she got there." },
      { id: "m1", role: "user", content: "i go in" },
      { id: "m2", role: "assistant", content: "She set the crate down. She tried the handle twice anyway. Nobody came." },
    ];
    const h = await armed(
      ["<REFINED>She tried the handle twice regardless of that.</REFINED>"],
      { blocks: blocks },
      msgs,
    );
    await h.front({
      type: "refine_selection",
      requestId: "r",
      chatId: "c1",
      messageId: "m2",
      picked: "She tried the handle twice anyway.",
      ahead: "She set the crate down. ",
    });
    await wait(80);
    const sent = JSON.stringify(h.asked[0].messages);
    // The reply around it, so the fragment is not read without its context.
    expect(sent).toContain("<reply_around_it>");
    expect(sent).toContain("<<<She tried the handle twice anyway.>>>");
    // And still not the worn one, whose setting is off.
    expect(sent).not.toContain("<worn_out>");
  });

  test("switching the worn setting on is all it takes", async () => {
    const habit = [
      { id: "m0", role: "assistant", content: "A shiver ran down her spine as the lamp guttered." },
      { id: "u1", role: "user", content: "i keep going" },
      { id: "a1", role: "assistant", content: "She pushed the door wider. A shiver ran down her spine." },
      { id: "u2", role: "user", content: "i keep going" },
      { id: "a2", role: "assistant", content: "The cold found the frame, and a shiver ran down her spine again." },
      { id: "u3", role: "user", content: "i keep going" },
      { id: "a3", role: "assistant", content: "She set the lamp on the sill and waited for the wind to drop." },
    ];
    const h = await armed(
      ["<REFINED>She put the lamp on the sill and waited for the wind to fall away.</REFINED>"],
      { blocks: blocks, wornOn: true, wornLeast: 3 },
      habit as Msg[],
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    const sent = JSON.stringify(h.asked[0].messages);
    expect(sent).toContain("<worn_out>");
    expect(sent).toContain("shiver ran down her spine");
  });
});

// What each pass of a chain did. With "Each pass uses its preset's model setup"
// on, the panel sends the setup's values with a pass; a pass without one uses
// the Model tab's settings.
describe("a pass on its own model setup", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The ferry was late again, and the dock was cold." },
    { id: "m1", role: "user", content: "i wait" },
    { id: "m2", role: "assistant", content: text },
  ];
  const pass = (name: string, mark: string, model: any = null) => ({
    name: name,
    on: true,
    blocks: [
      { id: "which", name: "Which", on: true, role: "system", text: "<pass>\n" + mark + "\n</pass>" },
      { id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" },
    ],
    model: model,
  });
  const quick = {
    setup: "Quick fixes",
    connectionId: "conn-small",
    thinkingMode: "off",
    thinkingEffort: "medium",
    timeoutSecs: 60,
    samplers: { temperature: 0.2 },
    costIn: 2000000,
    costOut: 0,
  };
  const body = "Ines waited by the rail and, honestly, the wind was just really sharp.";
  const answers = [
    "<REFINED>Ines waited by the rail, and the wind was really sharp.</REFINED>",
    "<REFINED>Ines waited by the rail. The wind was sharp.</REFINED>",
  ];
  const main = {
    passMode: "many",
    connectionId: "conn-main",
    thinkingMode: "custom",
    thinkingEffort: "high",
    samplers: { temperature: 0.9 },
    costIn: 0,
    costOut: 0,
  };

  test("each pass is asked on its own connection, thinking and samplers", async () => {
    const h = await armed(answers, { ...main, passes: [pass("Prose", "PASS ONE"), pass("Fixes", "PASS TWO", quick)] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.asked.length).toBe(2);
    expect(h.asked[0].connection_id).toBe("conn-main");
    expect(h.asked[0].reasoning).toEqual({ source: "custom", effort: "high" });
    expect(h.asked[0].parameters).toEqual({ temperature: 0.9 });
    expect(h.asked[1].connection_id).toBe("conn-small");
    expect(h.asked[1].reasoning).toEqual({ source: "off" });
    expect(h.asked[1].parameters).toEqual({ temperature: 0.2 });
  });

  test("each call tells the panel its own wait", async () => {
    const h = await armed(answers, { ...main, timeoutSecs: 240, passes: [pass("Prose", "PASS ONE"), pass("Fixes", "PASS TWO", quick)] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    const asks = h.sent.filter((m: any) => m.type === "refine_progress" && (m.stage === "asking" || m.stage === "thinking"));
    // Each call says its wait, both where the pass starts and where the call
    // is made, and the pass with thinking off is never said to be thinking.
    // The first pass thinks on high, so Fit the wait to the model gives it
    // twice the wait.
    expect(asks.map((m: any) => m.waitSecs)).toEqual([480, 480, 60, 60]);
    expect(asks.map((m: any) => m.stage)).toEqual(["thinking", "thinking", "asking", "asking"]);
  });

  test("with Fit the wait to the model off, each call says the wait as it is set", async () => {
    const h = await armed(answers, { ...main, timeoutSecs: 240, waitFit: false, passes: [pass("Prose", "PASS ONE"), pass("Fixes", "PASS TWO", quick)] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    const asks = h.sent.filter((m: any) => m.type === "refine_progress" && (m.stage === "asking" || m.stage === "thinking"));
    expect(asks.map((m: any) => m.waitSecs)).toEqual([240, 240, 60, 60]);
  });

  test("a pass with no model setup runs on the Model tab", async () => {
    const h = await armed(answers, { ...main, passes: [pass("Prose", "PASS ONE"), pass("More", "PASS TWO")] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.asked.map((a: any) => a.connection_id)).toEqual(["conn-main", "conn-main"]);
  });

  test("the cost is priced at the prices of the model each pass ran on", async () => {
    const h = await armed(answers, { ...main, passes: [pass("Prose", "PASS ONE"), pass("Fixes", "PASS TWO", quick)] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(200);
    const used = h.sent.filter((m: any) => m.type === "refine_used");
    expect(used.length).toBe(2);
    // The first pass is on the Model tab, priced at 0. The second is priced at
    // 2 per input token, so the total is twice what the second pass sent.
    expect(used[0].cost).toBe(0);
    expect(used[1].cost).toBeCloseTo((used[1].sent - used[0].sent) * 2, 6);
    expect(used[1].cost).toBeGreaterThan(0);
  });

  test("what each pass changed names the model setup it ran on", async () => {
    const h = await armed(answers, { ...main, passes: [pass("Prose", "PASS ONE"), pass("Fixes", "PASS TWO", quick)] }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    const steps = (h.sent.find((m: any) => m.type === "refine_steps") || {}).steps || [];
    expect(steps.map((x: any) => x.setup)).toEqual(["", "Quick fixes"]);
  });

  test("the preview shows the first pass on its model setup, with its prices", async () => {
    const h = await armed([], { ...main, passes: [pass("Fixes", "PASS ONE", quick), pass("Prose", "PASS TWO")] }, reply(body));
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1" });
    await wait(80);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    expect(got.connectionId).toBe("conn-small");
    expect(got.reasoning).toEqual({ source: "off" });
    expect(got.parameters).toEqual({ temperature: 0.2 });
    expect(got.setup).toBe("Quick fixes");
    expect(got.prices).toEqual({ in: 2000000, out: 0 });
  });
});

// Replies run the passes for replies. Your own messages run the passes for
// your messages, or run once with their own prompt when that list is empty.
// Neither side ever runs the other side's passes.
describe("several passes and your own messages", () => {
  const pass = (name: string, mark: string, model: any = null) => ({
    name: name,
    on: true,
    blocks: [
      { id: "which", name: "Which", on: true, role: "system", text: "<pass>\n" + mark + "\n</pass>" },
      { id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" },
    ],
    model: model,
  });
  const base = {
    passMode: "many",
    passes: [pass("A", "REPLY PASS ONE"), pass("B", "REPLY PASS TWO")],
    userBlocks: [{ id: "u", name: "Mine", on: true, role: "user", text: "OWN MESSAGE PROMPT {{message}}" }],
  };
  const yours = { ...base, passesYours: [pass("C", "OWN PASS ONE"), pass("D", "OWN PASS TWO")] };
  const said = (h: any, i: number) => JSON.stringify(h.asked[i].messages);

  test("with no passes for your messages, yours is refined once, with the prompt for your messages", async () => {
    const h = await armed(["<REFINED>I walk through the gate.</REFINED>"], base);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(150);
    expect(h.asked.length).toBe(1);
    expect(said(h, 0)).toContain("OWN MESSAGE PROMPT");
    expect(said(h, 0)).not.toContain("PASS");
  });

  test("with passes for your messages, yours runs them in order, and never the reply passes", async () => {
    const h = await armed(["<REFINED>I walk through the gate.</REFINED>", "<REFINED>I walk through the open gate.</REFINED>"], yours);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(150);
    expect(h.asked.length).toBe(2);
    expect(said(h, 0)).toContain("OWN PASS ONE");
    expect(said(h, 1)).toContain("OWN PASS TWO");
    // The second pass is handed what the first wrote.
    expect(said(h, 1)).toContain("I walk through the gate.");
    expect(said(h, 0) + said(h, 1)).not.toContain("REPLY PASS");
    expect(h.writes[h.writes.length - 1].content).toBe("I walk through the open gate.");
  });

  test("a reply runs the passes for replies, and never the ones for your messages", async () => {
    const h = await armed(["<REFINED>The gate stood open when she arrived.</REFINED>", "<REFINED>The gate was open when she arrived.</REFINED>"], yours);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.asked.length).toBe(2);
    expect(said(h, 0)).toContain("REPLY PASS ONE");
    expect(said(h, 1)).toContain("REPLY PASS TWO");
    expect(said(h, 0) + said(h, 1)).not.toContain("OWN PASS");
  });

  test("a pass for your messages runs on its own model setup", async () => {
    const quick = { setup: "Quick", connectionId: "conn-small", thinkingMode: "off", thinkingEffort: "medium", timeoutSecs: 60, samplers: {}, costIn: 0, costOut: 0 };
    const h = await armed(["<REFINED>I walk through the gate.</REFINED>"], { ...base, connectionId: "conn-main", passesYours: [pass("C", "OWN PASS ONE", quick)] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(150);
    expect(h.asked[0].connection_id).toBe("conn-small");
  });

  test("See what gets sent shows the first pass for your messages, and names them", async () => {
    const h = await armed([], yours);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m1" });
    await wait(80);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    const text = (got.messages || []).map((m: any) => m.content).join("\n");
    expect(text).toContain("OWN PASS ONE");
    expect(text).not.toContain("REPLY PASS");
    expect(got.passes).toEqual(["C", "D"]);
  });

  test("with one pass, your own messages ignore both lists", async () => {
    const h = await armed(["<REFINED>I walk through the gate.</REFINED>"], { ...yours, passMode: "one" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(150);
    expect(h.asked.length).toBe(1);
    expect(said(h, 0)).toContain("OWN MESSAGE PROMPT");
  });
});

describe("what each pass changed", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate stood open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];
  const pass = (name: string) => ({
    name: name,
    on: true,
    blocks: [
      { id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" },
    ],
  });
  const body = "She stepped through the gate and, suddenly, the cold just hit her hard.";
  const steps = (h: any) => (h.sent.filter((x: any) => x && x.type === "refine_steps").pop() || {}).steps || [];

  test("a chain reports a step for each pass, in order", async () => {
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold hit her hard.</REFINED>",
        "<REFINED>She stepped through, and the cold took her breath away.</REFINED>",
      ],
      { passMode: "many", passes: [pass("Cut the filler"), pass("Fix the rhythm")] },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(140);
    const got = steps(h);
    expect(got.length).toBe(2);
    expect(got.map((s: any) => s.name)).toEqual(["Cut the filler", "Fix the rhythm"]);
  });

  test("each step says what it was handed and what it gave back", async () => {
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold hit her hard.</REFINED>",
        "<REFINED>She stepped through, and the cold took her breath away.</REFINED>",
      ],
      { passMode: "many", passes: [pass("Cut the filler"), pass("Fix the rhythm")] },
      reply(body),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(140);
    const got = steps(h);
    // The first pass starts from the reply, and each one after starts where the
    // one before it finished. Without that they would all read as starting from
    // the original, which is the thing this is for.
    expect(got[0].before).toBe(body);
    expect(got[0].after).toBe("She stepped through the gate and the cold hit her hard.");
    expect(got[1].before).toBe(got[0].after);
    expect(got[1].after).toBe("She stepped through, and the cold took her breath away.");
  });

  test("one pass reports nothing, since there is nothing to break down", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her at once.</REFINED>"], { passMode: "one" }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(steps(h).length).toBe(0);
  });

  test("a chain refused on the total still reports its passes", async () => {
    // The refusal says which limit was hit. This says which pass hit it, which
    // is the half a reader cannot get anywhere else.
    const long = "She stepped through the gate and, quite suddenly, the cold of the yard just hit her all at once, hard.";
    const h = await armed(
      [
        "<REFINED>She stepped through the gate and the cold of the yard hit her all at once.</REFINED>",
        "<REFINED>She stepped through the gate and the cold hit her at once.</REFINED>",
        "<REFINED>She went through, and the cold hit.</REFINED>",
      ],
      { passMode: "many", passes: [pass("One"), pass("Two"), pass("Three")], minShrinkPct: 40 },
      reply(long),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(180);
    expect(h.writes.length).toBe(0);
    expect(steps(h).length).toBe(3);
  });
});

// Each pass is a model call, so the list cannot be allowed to run away with
// somebody's bill.
describe("how many passes one refine will walk", () => {
  test("a list longer than the cap is cut to it", async () => {
    const one = (n: number) => ({
      name: "Pass " + n,
      on: true,
      blocks: [{ id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" }],
    });
    const answers = new Array(20)
      .fill("")
      .map((_, i) => "<REFINED>A rewrite from pass " + i + ", long enough to keep as it stands.</REFINED>");
    const h = await armed(
      answers,
      { passMode: "many", passes: new Array(20).fill(0).map((_, i) => one(i + 1)) },
      [
        { id: "m0", role: "assistant", content: "The yard gate stood open when she got there." },
        { id: "m1", role: "user", content: "i go in" },
        { id: "m2", role: "assistant", content: "A rewrite from pass zero, long enough to keep as it stands." },
      ],
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(400);
    expect(h.asked.length).toBe(6);
  });
});

// A straight quote is not always somebody speaking, and reading one as dialogue
// drops every word after it from the counting.
describe("quotes that are not dialogue", () => {
  const chatWith = (replies: string[]): Msg[] => {
    const out: Msg[] = [{ id: "m0", role: "assistant", content: "The yard gate stood open." }];
    replies.forEach((text, i) => {
      out.push({ id: "u" + i, role: "user", content: "i keep going" });
      out.push({ id: "a" + i, role: "assistant", content: text });
    });
    return out;
  };
  const WORN = { id: "worn", name: "Worn", on: true, role: "system", text: "<worn>\n{{overused}}\n</worn>" };
  const wornSent = (h: any): string => {
    const all = JSON.stringify(h.asked[0].messages);
    const hit = /<worn>\\n([\s\S]*?)\\n<\/worn>/.exec(all);
    return hit ? hit[1] : "";
  };

  test("a measurement mark does not hide the narration after it", async () => {
    // The habit sits after the inch mark in every reply. Read as an opening
    // quote, the whole of it is thrown away and nothing is ever found.
    const replies = [
      'The gap was 6" wide and the wind came straight through it.',
      'The gap was 4" wide and the wind came straight through it again.',
      'The gap was 8" wide and the wind came straight through it once more.',
      "She packed the frame with rag and sat back down.",
    ];
    const h = await armed(
      ["<REFINED>She packed the frame with rag and then sat back down again.</REFINED>"],
      { blocks: PROMPT.concat([WORN]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    expect(wornSent(h)).toContain("wind came straight through it");
  });

  test("real dialogue is still left out", async () => {
    const replies = [
      'She shrugged. "I told you about the gate," she said.',
      'He looked away. "I told you about the gate."',
      'The dog barked. "I told you about the gate," she repeated.',
      "She packed the frame with rag and sat back down.",
    ];
    const h = await armed(
      ["<REFINED>She packed the frame with rag and then sat back down again.</REFINED>"],
      { blocks: PROMPT.concat([WORN]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    expect(wornSent(h)).not.toContain("told you about the gate");
  });

  test("curly quotes are read by their shape", async () => {
    const replies = [
      "She shrugged. “I told you about the gate,” she said.",
      "He looked away. “I told you about the gate.”",
      "The dog barked. “I told you about the gate,” she repeated.",
      "She packed the frame with rag and sat back down.",
    ];
    const h = await armed(
      ["<REFINED>She packed the frame with rag and then sat back down again.</REFINED>"],
      { blocks: PROMPT.concat([WORN]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    expect(wornSent(h)).not.toContain("told you about the gate");
  });
});

// A place, an institution or a thing the story is about repeats because the
// story is about it. Telling somebody their own setting is a habit is telling
// them to stop writing their story.
describe("the story's own words are not a habit", () => {
  const WORN = { id: "worn", name: "Worn", on: true, role: "system", text: "<worn>\n{{overused}}\n</worn>" };
  const wornSent = (h: any): string => {
    const all = JSON.stringify(h.asked[0].messages);
    const hit = /<worn>\\n([\s\S]*?)\\n<\/worn>/.exec(all);
    return hit ? hit[1] : "";
  };
  const chatWith = (replies: string[]): Msg[] => {
    const out: Msg[] = [{ id: "m0", role: "assistant", content: "The gate stands open." }];
    replies.forEach((text, i) => {
      out.push({ id: "u" + i, role: "user", content: "i keep going" });
      out.push({ id: "a" + i, role: "assistant", content: text });
    });
    return out;
  };

  test("something the card says is not reported", async () => {
    // The card calls her a ferry pilot who has crossed the same water. A story
    // about that will say it, and saying it is not a habit.
    const replies = [
      "She had crossed the same water for years and thought nothing of it.",
      "Anyone who had crossed the same water that long stopped looking at it.",
      "She had crossed the same water in worse weather than this.",
      "The lamp guttered and she put a hand over it.",
    ];
    const h = await armed(
      ["<REFINED>The lamp guttered, and she cupped a hand around it to keep it lit.</REFINED>"],
      { blocks: PROMPT.concat([WORN]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    expect(wornSent(h)).not.toContain("crossed the same water");
  });

  test("but a habit the story never mentions still is", async () => {
    const replies = [
      "A shiver ran down her spine as the lamp guttered out.",
      "She pushed the door wider. A shiver ran down her spine.",
      "The cold found the frame, and a shiver ran down her spine again.",
      "The lamp guttered and she put a hand over it.",
    ];
    const h = await armed(
      ["<REFINED>The lamp guttered, and she cupped a hand around it to keep it lit.</REFINED>"],
      { blocks: PROMPT.concat([WORN]), wornOn: true, wornLeast: 3 },
      chatWith(replies),
    );
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "a3" });
    await wait(80);
    expect(wornSent(h)).toContain("shiver ran down her spine");
  });
});

// A chain is several calls with real time between them, so the window for the
// reply to be replaced underneath it is as many times wider as there are passes.
describe("a chain stops when the reply is on its way out", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate stood open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];
  const pass = (name: string) => ({
    name: name,
    on: true,
    blocks: [{ id: "turn", name: "The turn", on: true, role: "user", text: "<turn_to_refine>\n{{message}}\n</turn_to_refine>" }],
  });
  const six = [pass("One"), pass("Two"), pass("Three"), pass("Four"), pass("Five"), pass("Six")];
  const body = "She stepped through the gate and, suddenly, the cold just hit her hard.";
  const answers = new Array(8)
    .fill("")
    .map((_, i) => "<REFINED>She stepped through the gate and the cold hit her, take " + i + ".</REFINED>");

  test("all six run when nothing interrupts", async () => {
    const h = await armed(answers, { passMode: "many", passes: six }, reply(body));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(400);
    expect(h.asked.length).toBe(6);
    expect(h.writes.length).toBe(1);
  });

  test("but a reply starting partway through stops it there", async () => {
    // Announced while the second pass is being answered, which is Auto Retry
    // swiping the reply or the reader pressing regenerate.
    let calls = 0;
    const h = await armed(answers, { passMode: "many", passes: six }, reply(body), {
      whileAsking: () => {
        calls++;
        if (calls === 2) h.started({ chatId: "c1" });
      },
    } as any);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(400);
    // Two paid for rather than six, and nothing written over a reply that is
    // being replaced anyway.
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
  });

  test("and it says which pass it stopped after", async () => {
    let calls = 0;
    const h = await armed(answers, { passMode: "many", passes: six }, reply(body), {
      whileAsking: () => {
        calls++;
        if (calls === 2) h.started({ chatId: "c1" });
      },
    } as any);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(400);
    expect(h.sent.map((x: any) => String(x.why || "")).join(" ")).toMatch(/stopped after pass 2 of 6/i);
  });
});

// Taking a selection out. No model call at all: the same mapping from rendered
// text back onto the raw source that a refine of a selection uses, then the gap
// is closed and the message is saved. The checks here are about the gap, since
// that is the part a person notices and the part nothing else covers.
describe("taking out what you selected", () => {
  const reply = (text: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: text },
  ];

  const cut = (h: any, picked: string, ahead = "") =>
    h.front({
      type: "snip_selection",
      requestId: "r",
      chatId: "c1",
      messageId: "m2",
      picked: picked,
      ahead: ahead,
    });

  test("the selection goes and the rest of the message stays", async () => {
    const h = await armed([], {}, reply("She set the crate down. The lock had been changed. Nobody was in."));
    await cut(h, "The lock had been changed.");
    await wait(50);
    expect(h.body("m2")).toBe("She set the crate down. Nobody was in.");
  });

  test("a selection with straight quotes comes out of a reply that holds curly ones", async () => {
    const h = await armed([], {}, reply("She set the crate down. The lock’d been changed. Nobody was in."));
    await cut(h, "The lock'd been changed.");
    await wait(50);
    expect(h.body("m2")).toBe("She set the crate down. Nobody was in.");
  });

  test("and no model is asked anything", async () => {
    const h = await armed([], {}, reply("She set the crate down. The lock had been changed. Nobody was in."));
    await cut(h, "The lock had been changed.");
    await wait(50);
    expect(h.asked.length).toBe(0);
  });

  test("one space is left between the two halves, not two", async () => {
    const h = await armed([], {}, reply("He waited a while, counting, and then he knocked."));
    await cut(h, "counting, ", "He waited a while, ");
    await wait(50);
    expect(h.body("m2")).toBe("He waited a while, and then he knocked.");
  });

  // The space in front of the selection, not inside it, which is what a double
  // click hands over. Closing the gap with a space would put one before the
  // period.
  test("a space is not left sitting in front of a period", async () => {
    const h = await armed([], {}, reply("She counted the coins twice over."));
    await cut(h, "twice over", "She counted the coins ");
    await wait(50);
    expect(h.body("m2")).toBe("She counted the coins.");
  });

  test("taking the front off does not leave the line starting with a space, and the next word gets a capital", async () => {
    const h = await armed([], {}, reply("Even so, the door held."));
    await cut(h, "Even so, ");
    await wait(50);
    expect(h.body("m2")).toBe("The door held.");
  });

  // The words after the last comma of a sentence, selected without the
  // comma, as a double click or a drag over them hands them over.
  test("the last words after a comma take the comma with them", async () => {
    const text = "Pell scraped the frost off the step, slow and careful, methodical. Then he went in.";
    for (const picked of ["methodical", " methodical"]) {
      const h = await armed([], {}, reply(text));
      await cut(h, picked, picked[0] === " " ? "Pell scraped the frost off the step, slow and careful," : "Pell scraped the frost off the step, slow and careful, ");
      await wait(50);
      expect(h.body("m2")).toBe("Pell scraped the frost off the step, slow and careful. Then he went in.");
    }
  });

  test("words between two commas leave one comma, and words before a first comma take it", async () => {
    let h = await armed([], {}, reply("The loft was dark, cold, and empty."));
    await cut(h, "cold", "The loft was dark, ");
    await wait(50);
    expect(h.body("m2")).toBe("The loft was dark, and empty.");
    h = await armed([], {}, reply("Pell nodded. Without a word, he took the lamp."));
    await cut(h, "Without a word", "Pell nodded. ");
    await wait(50);
    expect(h.body("m2")).toBe("Pell nodded. He took the lamp.");
  });

  test("a whole paragraph out leaves one blank line, not two", async () => {
    const h = await armed([], {}, reply("The first thing.\n\nThe middle thing.\n\nThe last thing."));
    await cut(h, "The middle thing.", "The first thing.\n\n");
    await wait(50);
    expect(h.body("m2")).toBe("The first thing.\n\nThe last thing.");
  });

  test("the second of two identical runs is the one taken", async () => {
    const h = await armed([], {}, reply("She nodded. He spoke. She nodded. It ended."));
    await cut(h, "She nodded. ", "She nodded. He spoke. ");
    await wait(50);
    expect(h.body("m2")).toBe("She nodded. He spoke. It ended.");
  });

  test("a selection inside italics never leaves a marker unclosed", async () => {
    const h = await armed([], {}, reply("*She waited there, counting, for a long while.*"));
    await cut(h, "counting, ", "She waited there, ");
    await wait(50);
    // Whatever the span came out as, the emphasis still opens and closes.
    const marks = (h.body("m2").match(/\*/g) || []).length;
    expect(marks % 2).toBe(0);
    expect(h.body("m2")).not.toContain("counting");
  });

  test("selecting the whole message is refused rather than emptying it", async () => {
    const body = "There was nothing else to say.";
    const h = await armed([], {}, reply(body));
    await cut(h, body);
    await wait(50);
    expect(h.body("m2")).toBe(body);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
    expect(done.why).toMatch(/empty/i);
  });

  test("a selection that is not in the message any more takes nothing", async () => {
    const body = "She set the crate down.";
    const h = await armed([], {}, reply(body));
    await cut(h, "a line from some other reply");
    await wait(50);
    expect(h.body("m2")).toBe(body);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
  });

  test("an empty selection takes nothing", async () => {
    const body = "She set the crate down.";
    const h = await armed([], {}, reply(body));
    await cut(h, "   ");
    await wait(50);
    expect(h.body("m2")).toBe(body);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
  });

  test("the model's own working is left where it is", async () => {
    const h = await armed(
      [],
      {},
      reply("<think>weigh the cold against the light</think>She went in. The hall was dark."),
    );
    await cut(h, "The hall was dark.", "She went in. ");
    await wait(50);
    expect(h.body("m2")).toContain("<think>weigh the cold against the light</think>");
    expect(h.body("m2")).not.toContain("The hall was dark.");
  });

  test("it is offered back the same way a refine is", async () => {
    const h = await armed([], {}, reply("She set the crate down. The lock had been changed. Nobody was in."));
    await cut(h, "The lock had been changed.");
    await wait(50);
    const told = h.sent.find((m: any) => m.type === "refined");
    expect(told.kind).toBe("snip");
    expect(told.before).toContain("The lock had been changed.");
    expect(told.after).not.toContain("The lock had been changed.");
  });

  test("a chat switched off is left alone", async () => {
    const body = "She set the crate down. The lock had been changed.";
    const h = await armed([], {}, reply(body));
    await h.front({ type: "set_chats_off", chats: ["c1"] });
    await cut(h, "The lock had been changed.");
    await wait(50);
    expect(h.body("m2")).toBe(body);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
  });
});

// A snip refuses what a refine refuses, edits in place whatever the swipe
// setting, and takes with it marks whose whole content is taken, such as
// backticks or a color tag.
describe("a snip takes the marks around what it takes out", () => {
  const one = (text: string): Msg[] => {
    const msgs = chat() as any[];
    msgs[2].swipes = [text];
    msgs[2].swipe_id = 0;
    msgs[2].content = text;
    return msgs as Msg[];
  };
  const snip = (h: any, picked: string, ahead: string) =>
    h.front({ type: "snip_selection", requestId: "r", chatId: "c1", messageId: "m2", picked, ahead });

  test("all of a word in backticks takes the backticks too", async () => {
    const h = await armed([], {}, one("Tilda found `the brass key` under the mat."));
    await snip(h, "the brass key", "Tilda found ");
    await wait(60);
    expect(h.body("m2")).toBe("Tilda found under the mat.");
  });

  test("all of a colored word takes its font tag too", async () => {
    const h = await armed([], {}, one('Corwen said <font color="#c03a2b">never</font> twice.'));
    await snip(h, "never", "Corwen said ");
    await wait(60);
    expect(h.body("m2")).toBe("Corwen said twice.");
  });

  test("part of a word in backticks leaves the backticks around the rest", async () => {
    const h = await armed([], {}, one("Tilda found `the brass key` under the mat."));
    await snip(h, "brass ", "Tilda found the ");
    await wait(60);
    expect(h.body("m2")).toBe("Tilda found `the key` under the mat.");
  });
});

describe("a snip edits the swipe on screen and never adds one", () => {
  const WAS = "She stepped through and, suddenly, the cold just hit her.";
  const withSwipes = (list: string[], showing: number): Msg[] => {
    const msgs = chat() as any[];
    msgs[2].swipes = list.slice();
    msgs[2].swipe_id = showing;
    msgs[2].content = list[showing];
    return msgs as Msg[];
  };
  const snip = (h: any, picked: string, ahead: string) =>
    h.front({ type: "snip_selection", requestId: "r", chatId: "c1", messageId: "m2", picked, ahead });

  test("with the swipe setting on, a snip still writes in place", async () => {
    const h = await armed([], { asSwipe: true }, withSwipes([WAS], 0));
    await snip(h, ", suddenly,", "She stepped through and");
    await wait(60);
    const p = h.lastPatch("m2");
    expect(p.swipes.length).toBe(1);
    expect(p.swipe_id).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and the cold just hit her.");
  });

  test("so a second snip on the same message finds what it was asked for", async () => {
    const h = await armed([], { asSwipe: true }, withSwipes([WAS], 0));
    await snip(h, ", suddenly,", "She stepped through and");
    await wait(60);
    await snip(h, "just ", "She stepped through and the cold ");
    await wait(60);
    const results = h.sent.filter((m: any) => m.type === "snip_result");
    expect(results.every((r: any) => r.ok !== false)).toBe(true);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // The record says one swipe is showing and the screen shows another, which
  // is what a refine added as a swipe leaves when the view does not follow it.
  // The selection was made on screen, so that is the swipe it belongs to.
  test("a selection from the swipe on screen is found when the record points elsewhere", async () => {
    const refined = "She stepped through and the cold hit her.";
    const h = await armed([], {}, withSwipes([WAS, refined], 1));
    await snip(h, ", suddenly,", "She stepped through and");
    await wait(60);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done && done.ok).not.toBe(false);
    const p = h.lastPatch("m2");
    expect(p.swipes[0]).toBe("She stepped through and the cold just hit her.");
    // The refine is left as it was, and the swipe you edited is the one showing.
    expect(p.swipes[1]).toBe(refined);
    expect(p.swipe_id).toBe(0);
  });

  test("but not when two swipes both hold it, since there is no telling which was meant", async () => {
    const h = await armed([], {}, withSwipes(["Rain, suddenly, on the glass.", WAS, "The dog barked."], 2));
    await snip(h, ", suddenly,", "Rain");
    await wait(60);
    // Two swipes hold it, and neither is the one on record.
    const h2 = await armed([], {}, withSwipes([WAS, WAS.replace("her", "him"), "The dog barked."], 2));
    await snip(h2, ", suddenly,", "She stepped through and");
    await wait(60);
    const done = h2.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
    expect(done.why).toMatch(/not in that message/i);
  });
});

describe("what a snip refuses, matching the refine beside it", () => {
  const withGreeting = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The yard gate was already open when she got there." },
    { id: "m1", role: "user", content: "i go in" },
    { id: "m2", role: "assistant", content: "She went in and the hall was dark." },
  ];

  test("the greeting is not edited", async () => {
    const was = "The yard gate was already open when she got there.";
    const h = await armed([], {}, withGreeting());
    await h.front({
      type: "snip_selection",
      requestId: "r",
      chatId: "c1",
      messageId: "m0",
      picked: "already open ",
      ahead: "The yard gate was ",
    });
    await wait(50);
    expect(h.body("m0")).toBe(was);
    const done = h.sent.find((m: any) => m.type === "snip_result");
    expect(done.ok).toBe(false);
    expect(done.why).toMatch(/greeting/i);
  });

  test("and the refine beside it refuses the greeting the same way", async () => {
    const was = "The yard gate was already open when she got there.";
    const h = await armed(["<REFINED>The gate stood open.</REFINED>"], {}, withGreeting());
    await h.front({
      type: "refine_selection",
      requestId: "r",
      chatId: "c1",
      messageId: "m0",
      picked: "already open ",
      ahead: "The yard gate was ",
    });
    await wait(60);
    expect(h.body("m0")).toBe(was);
  });

  test("your own message is still yours to snip", async () => {
    const h = await armed([], {}, withGreeting());
    await h.front({
      type: "snip_selection",
      requestId: "r",
      chatId: "c1",
      messageId: "m1",
      picked: " in",
      ahead: "i go",
    });
    await wait(50);
    expect(h.body("m1")).toBe("i go");
  });
});

// Several rewrites written at the same time. The first that passes every check
// is saved and the rest are stopped, so nothing is paid for past the answer.
describe("several rewrites at once", () => {
  const GOOD = "<REFINED>She stepped through and the cold hit her.</REFINED>";
  const REFUSED = "I'm sorry, but I can't help with that.";

  test("off by default, so one ask is one call", async () => {
    const h = await armed([GOOD]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });

  test("on, one ask writes that many at the same time", async () => {
    const h = await armed([REFUSED, GOOD, GOOD], { refineAtOnce: true, refineAtOnceCount: 3 }, chat(), { delays: [5, 10, 200] });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(3);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("the first that passes is used, and the slower ones are stopped", async () => {
    const h = await armed([REFUSED, GOOD, GOOD], { refineAtOnce: true, refineAtOnceCount: 3 }, chat(), { delays: [5, 10, 300] });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.stoppedCalls).toEqual([2]);
    expect(h.writes.length).toBe(1);
  });

  test("with none passing, nothing is saved and the reason is given", async () => {
    const h = await armed([REFUSED], { refineAtOnce: true, refineAtOnceCount: 2 }, chat(), { delays: [5, 10] });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/declined to rewrite/i);
  });

  // A provider's filter stopping one of them is a refusal, which a new try can
  // fix, so it is the failure kept over one that a new try cannot fix.
  test("a refusal through the provider's filter among them is asked again", async () => {
    const h = await armed(
      ["unused", "<REFINED>Short.</REFINED>", GOOD, GOOD],
      { refineAtOnce: true, refineAtOnceCount: 2, retryRefine: 1 },
      chat(),
      { delays: [5, 10, 5, 10], errorsAt: { 0: "Generation failed: prohibited_content" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(4);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  // A decline for asking the model to write out its thinking comes back the
  // same on every try, so it is not asked again, at once or one at a time.
  test("a decline as reasoning_extraction is not asked again", async () => {
    const no = "Lantern generation failed: The provider declined the response (reasoning_extraction).";
    const h = await armed(
      ["unused", "unused", GOOD, GOOD],
      { refineAtOnce: true, refineAtOnceCount: 2, retryRefine: 2 },
      chat(),
      { delays: [5, 10, 5, 10], errorsAt: { 0: no, 1: no } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/reasoning_extraction/);
  });

  test("and one decline among them stops the others and is not asked again", async () => {
    const no = "Lantern generation failed: The provider declined the response (reasoning_extraction).";
    const h = await armed(
      ["unused", "<REFINED>Short.</REFINED>", GOOD, GOOD],
      { refineAtOnce: true, refineAtOnceCount: 2, retryRefine: 2 },
      chat(),
      { delays: [5, 200, 5, 10], errorsAt: { 0: no } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(300);
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
    expect(h.skipped().join(" ")).toMatch(/reasoning_extraction/);
  });

  // One of them failed in a way that may have been charged, and another was
  // turned away. The one that may have been charged decides: nothing is sent
  // again, whichever of them failed last.
  test("a call that may have been charged is not sent again, even when another was turned away after it", async () => {
    const h = await armed(
      [GOOD, GOOD, GOOD, GOOD],
      { refineAtOnce: true, refineAtOnceCount: 2, rateWaits: 2 },
      chat(),
      { delays: [5, 40, 5, 10], errorsAt: { 0: "Lantern request failed (504): Gateway Timeout, retry after 0.05 seconds", 1: "Lantern request failed (429): Rate limit reached, retry after 0.05 seconds" } },
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(1400);
    expect(h.asked.length).toBe(2);
    expect(h.writes.length).toBe(0);
    const why = h.skipped().join(" ");
    expect(why).toMatch(/504/);
    expect(why).toContain("It was not sent again");
  });

  test("a hand-edited count cannot go past five", async () => {
    const h = await armed([GOOD], { refineAtOnce: true, refineAtOnceCount: 40 }, chat(), { delays: [5] });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(5);
  });
});

// A reroll Auto Retry writes straight to the chat is handed over by the panel
// and goes through the automatic pass. What to refine also holds for manual
// refines.
describe("what to refine, asked for by hand", () => {
  const result = (h: any) => h.sent.filter((m: any) => m.type === "refine_result").pop();

  test("with replies only, your own message is refused and left as it was", async () => {
    const h = await armed(["<refined>I walk through it.</refined>"], { refineSide: "replies" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m1")).toBe("i walk through it");
    expect(result(h).why).toMatch(/only replies are refined, as set in What to refine/);
  });

  test("with your messages only, a reply is refused and left as it was", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { refineSide: "mine" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    expect(result(h).why).toMatch(/only your own messages are refined, as set in What to refine/);
  });

  test("a selection in a message on the side that is off is refused too", async () => {
    const h = await armed(["<refined>stride</refined>"], { refineSide: "replies" });
    await h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m1", picked: "walk", ahead: "i " });
    await wait(50);
    expect(h.asked.length).toBe(0);
    expect(h.body("m1")).toBe("i walk through it");
  });

  test("with both, each side is refined", async () => {
    const h = await armed(["<refined>I walk through it.</refined>"], { refineSide: "both" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(50);
    expect(h.body("m1")).toBe("I walk through it.");
  });

  test("Pick it for me can close the drawer, for the account that asked", async () => {
    const h = await armed([]);
    await h.front({ type: "close_drawer", requestId: "d1" }, "u7");
    await wait(20);
    expect(h.drawerCloses).toEqual([{ userId: "u7" }]);
    const got = h.sent.filter((m: any) => m.type === "close_drawer").pop();
    expect(got).toMatchObject({ requestId: "d1", ok: true });
  });

  test("a Lumiverse that cannot close the drawer is answered with no", async () => {
    for (const opts of [{ noUi: true }, { uiFail: "not allowed" }]) {
      const h = await armed([], {}, chat(), opts);
      await h.front({ type: "close_drawer", requestId: "d2" });
      await wait(20);
      const got = h.sent.filter((m: any) => m.type === "close_drawer").pop();
      expect(got).toMatchObject({ requestId: "d2", ok: false });
    }
  });

  test("the panel can ask whose each message is", async () => {
    const h = await armed([]);
    await h.front({ type: "message_roles", requestId: "q", chatId: "c1" });
    await wait(20);
    const got = h.sent.filter((m: any) => m.type === "message_roles").pop();
    expect(got.ok).toBe(true);
    expect(got.roles).toEqual({ m0: "assistant", m1: "user", m2: "assistant" });
  });
});

describe("a reroll Auto Retry added", () => {
  test("is refined by the automatic pass", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.");
  });

  test("not with the automatic pass off", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { refineOn: false });
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/automatic pass is switched off/);
  });

  // With the automatic pass off, the word swaps still run on a reroll, the
  // same as on any reply that ended.
  test("with the automatic pass off, its word swaps still run", async () => {
    const chat: Msg[] = [
      { id: "m0", role: "assistant", content: "The gate stands open." },
      { id: "m1", role: "user", content: "i walk through" },
      { id: "m2", role: "assistant", content: "Her pulse quickened as the gate swung wide." },
    ];
    const h = await armed([], { refineOn: false, swapOn: true, swaps: [{ find: "pulse quickened", put: "heart beat faster" }] }, chat);
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.body("m2")).toBe("Her heart beat faster as the gate swung wide.");
  });

  test("not with only your own messages refined", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"], { refineSide: "mine" });
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g9" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.stood().join(" ")).toMatch(/only your own messages are refined/);
  });

  test("the same reroll handed over twice is refined once", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.asked.length).toBe(1);
  });
});


// The panel's pop-ups are Lumiverse's own notifications. Lumiverse takes them
// only from the server side, so the panel sends its words to the backend.
describe("notifications the panel asks for", () => {
  test("are shown as Lumiverse's own, in the color asked for, to the account that asked", async () => {
    const h = await armed([]);
    await h.front({ type: "notify", kind: "warning", text: "A refine is already running." }, "u7");
    expect(h.notes).toEqual([{ kind: "warning", text: "A refine is already running.", opts: { userId: "u7", duration: 6000 } }]);
  });
  // Lumiverse cuts a notification at 500 characters. A longer one ends at a
  // whole sentence and points to the Log, which has all of it, and it stays
  // up long enough to read.
  test("a long one ends at a whole sentence, points to the Log, and stays up longer", async () => {
    const h = await armed([]);
    const one = "The connection for the rewrite was closed by the provider before any text came back. ";
    const long = one.repeat(8) + "Lumiverse said: the provider answered 502.";
    await h.front({ type: "notify", kind: "error", text: long }, "u7");
    const n = h.notes[0];
    expect(n.text.length).toBeLessThanOrEqual(500);
    expect(n.text.endsWith("came back. The Log has the whole message.")).toBe(true);
    expect(n.opts.duration).toBeGreaterThan(8000);
    expect(n.opts.duration).toBeLessThanOrEqual(30000);
  });
  test("an unknown color is shown as information", async () => {
    const h = await armed([]);
    await h.front({ type: "notify", kind: "shout", text: "Copied." });
    expect(h.notes.map((n: any) => n.kind)).toEqual(["info"]);
  });
  test("empty words show nothing", async () => {
    const h = await armed([]);
    await h.front({ type: "notify", kind: "success", text: "   " });
    expect(h.notes).toEqual([]);
  });
});

// A model can write British spelling. The refusal patterns take both, so a
// refusal spelled "fulfil" is caught the same as one spelled "fulfill".
describe("a refusal in British spelling", () => {
  test("is caught, and nothing is saved", async () => {
    const no = "<REFINED>I am not going to fulfil that request.</REFINED>";
    const h = await armed([no, no, no, no]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.writes.length).toBe(0);
    const why = (h.sent.filter((m: any) => m.type === "refine_result").pop() || {}).why;
    expect(why).toMatch(/declined to rewrite/);
  });
});

// A rewrite from a model that broke down while it wrote. Each check counts
// only what the rewrite has and the reply did not. The length limits are off
// here, so only this check decides.
describe("a broken rewrite", () => {
  const scene =
    "Wren pushed the ferry off the bank and let the current take it. The lamp on the far side was lit, " +
    "and Oriel stood under it with a ledger, counting. The water was high from the rain and the rope " +
    "creaked on its pulley. Halfway across, Wren cut the engine and listened. Nothing but the river and " +
    "a dog somewhere upstream. She started the engine again and steered for the light. ";
  const reply = (content = scene): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content },
  ];
  const loose = { maxGrowthPct: 0, minShrinkPct: 0 };
  const jumble =
    "然后system拒绝了道路data处理 ferryQ 心理model训练集准确率 lampFRS 桥已经断了 riverTL 没有人知道 rope路径 " +
    "ledgerRMB 数据集验证结果为 bankLWN 他们的mapping继续 engineQ 水还在不断上涨 pulleyTRV 天也越来越黑 lightFRN 结果 ";
  const cases: Array<[string, string, RegExp]> = [
    ["a jumble of languages", scene + jumble.repeat(3), /came back garbled/],
    ["broken characters", scene.replace(/ the /g, " thÃ© â€™ "), /came back garbled/],
    ["a switch to Russian for the rest of it", scene + "Затем дорога ушла вниз к реке, и никто не знал, куда идти дальше, потому что мост был сломан.", /came back garbled/],
    ["an instruction marker and card data", scene + "[/INST] [Character(\"Wren\")][Job(\"ferry pilot\")]", /prompt's own format/],
    ["the start of the next turn", scene + "\n<|im_start|>user\nI wave at the lamp.", /prompt's own format/],
    ["a phrase repeated to the end", scene + "the river and the river and ".repeat(16), /stuck repeating/],
    ["one word and a comma repeated to the end", scene + "The cold, wet, tired, " + "and, ".repeat(40) + "and,", /stuck repeating/],
    [
      "a list of terms with dotted names in it, ending with a period",
      scene +
        Array.from({ length: 150 }, (_, i) =>
          ["tide", "Ferry.io", "rope", "pulley/winch", "chart", "Lamp.app", "buoy", "hull", "keel", "dock", "oar", "sail", "mast"][(i * 7) % 13] + " " +
          ["log", "kit", "guide", "index", "gauge", "table", "scale", "notes", "list", "map", "plan"][(i * 3) % 11]).join(" ") +
        ".",
      /stuck repeating/,
    ],
    [
      "a tokenizer's marks for a space and a line break",
      scene + "She\u0120cut\u0120the\u0120engine.\u010A\"Quiet.\"\u0120Oriel\u0120closed\u0120the\u0120ledger\u0120and\u0120waited.",
      /came back garbled/,
    ],
    [
      "words run together with no spaces",
      scene + "Wrenkepthereyesonthelampandsaidnothing, and Orielcountedthecoinsasecondtimeforluck, thenshutthebookquietly.",
      /came back garbled/,
    ],
    [
      "a chain of words that grows, with one word four times, and a sentence after it",
      scene + "rope knot hitch cleat bollard mooring anchor chain cable line hawser warp painter sheet halyard " +
        "rope knot hitch cleat bollard mooring anchor chain cable line hawser warp painter sheet halyard ".repeat(4) +
        "tied tied tied tied tied TIED AGAIN THAT WORD starting over truly full last end pledge oath bond check test prove show tell.\n\nThe ferry reached the bank.",
      /stuck repeating/,
    ],
  ];
  for (const [label, answer, why] of cases) {
    test("refused: " + label, async () => {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(scene);
      expect(h.skipped().some((w: string) => why.test(w))).toBe(true);
    });
  }

  test("asked again with the note on, a broken rewrite gets the broken note", async () => {
    const h = await armed(
      ["<REFINED>" + scene + "[/INST] [Character(\"Wren\")]</REFINED>", "<REFINED>" + scene.replace("Wren pushed", "Wren shoved") + "</REFINED>"],
      { ...loose, retryRefine: 1, askNote: true },
      reply(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    const last = h.asked[1].messages[h.asked[1].messages.length - 1];
    expect(last.content).toMatch(/^Your last rewrite came back broken\./);
    expect(h.sent.some((m: any) => m.type === "refine_progress" && m.stage === "retrying" && m.note === "After a broken rewrite")).toBe(true);
  });

  test("saved: the same broken text when the reply already had it", async () => {
    const already = scene + "the river and the river and ".repeat(16);
    const h = await armed(["<REFINED>" + already.replace("Wren pushed", "Wren shoved") + "</REFINED>"], loose, reply(already));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(already.replace("Wren pushed", "Wren shoved").trim());
  });

  test("saved: a letter in Russian after a colon, which is written on purpose", async () => {
    const answer = scene + "The note read:\n\nЗатем дорога ушла вниз к реке, и никто не знал, куда идти дальше, потому что мост был сломан.";
    const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(answer);
  });

  test("saved: one well-known long word and a held scream", async () => {
    const answer = scene + "\"Supercalifragilisticexpialidocious,\" Oriel sang, and Wren shouted \"Noooooooooooooooooooooooooooo!\"";
    const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(answer);
  });

  const onPurpose: Array<[string, string]> = [
    ["a crowd's chant in quotation marks that close", scene + "The crowd on the bank roared, \"" + "Bring her home! ".repeat(25).trim() + "\""],
    ["lines written out after a colon", scene + "In the ledger Oriel wrote:\n\n" + "One boat crossed after dark and did not pay.\n".repeat(15)],
    ["a held laugh in asterisks that close", scene + "*Ha" + "ha".repeat(200) + "*"],
  ];
  for (const [label, answer] of onPurpose) {
    test("saved: repetition written on purpose, " + label, async () => {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(answer.trim());
    });
  }

  // Sentences said again and again, which do not have to reach the end.
  const sentenceLoops: Array<[string, string]> = [
    ["one sentence six times, then another six times", scene + "The rope creaks on its pulley. ".repeat(6) + "Oriel counts the boats again. ".repeat(6) + "Then they landed."],
    ["two sentences in turn, over and over", scene + "Wren watches the lamp. The river pulls at the hull. ".repeat(6) + "They reached the bank."],
    ["three sentences in turn, with an odd one between", scene + "Wren steers for the light.\nShe says nothing.\nShe steers.\n".repeat(4) + "She the.\n" + "Wren steers for the light.\nShe says nothing.\nShe steers.\n".repeat(5) + "The ferry bumped the pier."],
  ];
  for (const [label, answer] of sentenceLoops) {
    test("refused: " + label, async () => {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(scene);
      expect(h.skipped().some((w: string) => /stuck repeating/.test(w))).toBe(true);
    });
  }

  const sentencesOnPurpose: Array<[string, string]> = [
    ["a sentence said three times for effect", scene + "She would not turn back now. She would not turn back now. She would not turn back now. The pier was close."],
    ["a chant of sentences in quotation marks that close", scene + "The crowd on the bank roared, \"" + "Bring the ferry in. Bring the ferry in now. ".repeat(8).trim() + "\" Wren waved."],
    ["sentences written out after a colon", scene + "In the ledger Oriel wrote:\n" + "One boat crossed. One boat did not pay.\n".repeat(8)],
  ];
  for (const [label, answer] of sentencesOnPurpose) {
    test("saved: " + label, async () => {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply());
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(answer.trim());
    });
  }

  test("refused: a loop inside dialogue that never closes", async () => {
    const h = await armed(["<REFINED>" + scene + "\"Bring her home, " + "bring her home, ".repeat(25) + "</REFINED>"], loose, reply());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(scene);
    expect(h.skipped().some((w: string) => /stuck repeating/.test(w))).toBe(true);
  });

  // A rewrite that writes a character card or a prompt format on purpose, at
  // its start or after a colon, is kept, even when the message did not have
  // one. Here the message described them in words.
  const meant: Array<[string, string, string]> = [
    ["a character card",
      "Wren is a ferry pilot, blunt and wary.",
      "[Character(\"Wren\")]\n[Job(\"ferry pilot\")]\n[Mind(\"blunt\" + \"wary\")]"],
    ["a character card after a colon",
      "Here is the card for Wren: a ferry pilot, blunt and wary.",
      "Here is the card for Wren:\n\n[Character(\"Wren\")]\n[Job(\"ferry pilot\")]\n[Mind(\"blunt\" + \"wary\")]"],
    ["a template after a colon",
      "The template has an instruction heading, then a response heading.",
      "The template looks like this:\n### Instruction:\nWrite the crossing.\n### Response:"],
  ];
  for (const [label, original, answer] of meant) {
    test("saved: " + label + ", written on purpose", async () => {
      const h = await armed(["<REFINED>" + answer + "</REFINED>"], loose, reply(original));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(h.body("m2")).toBe(answer);
    });
  }

  test("saved with the check off", async () => {
    const answer = scene + "[/INST] [Character(\"Wren\")][Job(\"ferry pilot\")]";
    const h = await armed(["<REFINED>" + answer + "</REFINED>"], { ...loose, guardBroken: false }, reply());
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(answer);
  });

  test("asked again when Ask again is on", async () => {
    const good = scene.replace("Wren pushed", "Wren shoved").trim();
    const h = await armed(
      ["<REFINED>" + scene + "the river and the river and ".repeat(16) + "</REFINED>", "<REFINED>" + good + "</REFINED>"],
      { ...loose, retryRefine: 1 },
      reply(),
    );
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe(good);
  });
});

// Another extension's block in a reply. An extension can ask the model to write
// data into the reply inside a tag it named, which Lumiverse hides on screen and
// hands to that extension. A rewrite that changes the words inside makes a new
// block, and the extension acts on it a second time. The names here are made
// up; a hyphen in the name is what marks one.
describe("another extension's block in a reply", () => {
  const BLOCK = '<tide-note kind="dm">{"from":"Odile","text":"Bring the spare lantern."}</tide-note>';
  const withBlock = (body: string): Msg[] => {
    const c = chat();
    c[2].content = body;
    return c;
  };
  const turnOf = (h: any) => String(h.asked[0].messages[h.asked[0].messages.length - 1].content);
  const tokensIn = (h: any): string[] => turnOf(h).match(/\[\[AR\d+\]\]/g) || [];
  const body = "She stepped through and, suddenly, the cold just hit her.\n" + BLOCK;

  test("is hidden whole, with the words inside it", async () => {
    const h = await armed(["ok"], {}, withBlock(body));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(turnOf(h)).not.toContain("spare lantern");
    expect(turnOf(h)).not.toContain("tide-note");
    expect(tokensIn(h).length).toBe(0);
  });

  test("and comes back exactly as it was", async () => {
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"], {}, withBlock(body));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.\n" + BLOCK);
  });

  test("a tracker whose opening tag was left out, closed at the end, does not stop the story being refined", async () => {
    const tracker = "<ledger:room>Cellar</ledger:room>\n</ledger_state>";
    const h = await armed(["ok"], { thinkTags: "ledger_state" }, withBlock("She stepped through and, suddenly, the cold just hit her.\n\n" + tracker));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.asked.length).toBe(1);
    expect(turnOf(h)).toContain("the cold just hit her");
  });

  test("a block with a colon in its name is hidden whole too, as a tracker a preset writes with no tag around it", async () => {
    const tracker = "<ledger:room>\n  <spot>Cellar</spot>\n  <lamp>lit</lamp>\n</ledger:room>\n<ledger:mood>Odile: wary</ledger:mood>";
    const h = await armed(["ok"], {}, withBlock("She stepped through and, suddenly, the cold just hit her.\n\n" + tracker));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(turnOf(h)).not.toContain("Cellar");
    expect(turnOf(h)).not.toContain("wary");
    expect(turnOf(h)).toContain("the cold just hit her");
  });

  test("a tracker block left open at the end of the reply is hidden to the end and put back as it was", async () => {
    // The reply stopped part-way through the tracker: its last block has no
    // closer.
    const tracker = "<ledger:room>Cellar</ledger:room>\n<ledger:aside>\n  <aside>The ferry clerk is lying about the tide.</aside>";
    const h0 = await armed(["ok"], {}, withBlock("She stepped through and, suddenly, the cold just hit her.\n\n" + tracker));
    await h0.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(turnOf(h0)).toContain("the cold just hit her");
    expect(turnOf(h0)).not.toContain("ferry clerk");
    const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"], {}, withBlock("She stepped through and, suddenly, the cold just hit her.\n\n" + tracker));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toContain(tracker);
    expect(h.body("m2")).toContain("She stepped through and the cold hit her.");
  });

  // The shape a preset gives its tracker: many blocks one after another, in a
  // tag and comments of their own. A model leaves stand-ins like these out, so
  // it is never given them, and the tracker goes back as it was.
  const RUN =
    "<!-- LEDGER -->\n<ledger_state>\n" +
    ["hall", "attic", "yard", "well", "loft", "shed"].map((n) => "<ledger:" + n + ">\n  **" + n + "** | shut\n</ledger:" + n + ">").join("\n\n") +
    "\n</ledger_state>\n<!-- /LEDGER -->";
  const STORY = "She stepped through and, suddenly, the cold just hit her.";
  const BETTER = "She stepped through and the cold hit her.";
  for (const protectOn of [true, false]) {
    for (const [where, was, now] of [
      ["the end", STORY + "\n\n" + RUN, BETTER + "\n\n" + RUN],
      ["the start", RUN + "\n\n" + STORY, RUN + "\n\n" + BETTER],
    ]) {
      test("a tracker of many blocks at " + where + " is not sent and stays as it was, with the protect switch " + (protectOn ? "on" : "off"), async () => {
        const h = await armed(["<refined>" + BETTER + "</refined>"], { protectOn }, withBlock(was));
        await h.ended({ chatId: "c1", messageId: "m2" });
        await wait(50);
        expect(h.skipped()).toEqual([]);
        expect(h.body("m2")).toBe(now);
        expect(turnOf(h)).toContain(STORY);
        expect(tokensIn(h)).toEqual([]);
        expect(turnOf(h)).not.toMatch(/ledger|attic/i);
      });
    }
  }

  // Every switch is turned the other way, one at a time, and the refine still
  // has to save. A change to what is hidden from the model can work with a
  // switch on and throw every rewrite away with it off.
  const TRACKERS: Array<[string, string]> = [
    ["in a tag and comments of its own", RUN],
    ["with no tag around it", "<ledger:room>Cellar</ledger:room>\n<ledger:mood>Odile: wary</ledger:mood>"],
    ["in one block with a dash in its name", "<path-pick>\n1. Go down\n2. Wait\n</path-pick>"],
    ["with its opening tag left out", RUN.replace("<ledger_state>\n", "")],
    ["cut off part-way", "<ledger:room>Cellar</ledger:room>\n<ledger:aside>\n  The ferry clerk is lying"],
  ];
  // Switches that leave the reply alone on purpose, or hold the rewrite back
  // for a yes, so nothing is saved by itself.
  const LEAVES_IT = ["enabled", "refineOn", "confirmBeforeSave"];
  for (const [shape, tracker] of TRACKERS) {
    test("no switch makes a refine fail on a reply with a tracker " + shape, async () => {
      const { CONFIG } = __testing as any;
      const was = STORY + "\n\n" + tracker;
      const failed: string[] = [];
      const base: any = { ...CONFIG, ...RULES };
      const keys = Object.keys(CONFIG).filter((k) => typeof CONFIG[k] === "boolean" && LEAVES_IT.indexOf(k) < 0);
      await Promise.all(
        [""].concat(keys).map(async (k) => {
          const h = await armed(["<refined>" + BETTER + "</refined>", "<refined>" + BETTER + "</refined>"], k ? { [k]: !base[k] } : {}, withBlock(was));
          await h.ended({ chatId: "c1", messageId: "m2" });
          await wait(150);
          if (h.body("m2") !== BETTER + "\n\n" + tracker) failed.push((k ? k + " " + !base[k] : "nothing changed") + ": " + JSON.stringify(h.skipped()).slice(0, 160));
        }),
      );
      expect(failed).toEqual([]);
    });
  }

  test("the color tags of the last line stay in the story when a tracker follows them", async () => {
    const was = '<font color="#4a90b8">"Mind the step,"</font> she just said.\n<font color="#4a90b8">"It is loose."</font>\n\n' + RUN;
    const seen = await armed(["ok"], {}, withBlock(was));
    await seen.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    const t = tokensIn(seen);
    expect(t.length).toBe(4);
    const h = await armed(["<refined>" + t[0] + '"Mind the step,"' + t[1] + " she said.\n" + t[2] + '"It is loose."' + t[3] + "</refined>"], {}, withBlock(was));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe(was.replace("she just said", "she said"));
  });

  test("is hidden with the protect switch off too", async () => {
    const h = await armed(["ok"], { protectOn: false }, withBlock(body));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(turnOf(h)).not.toContain("spare lantern");
  });

  test("so is one that closes itself", async () => {
    const h = await armed(["ok"], {}, withBlock("She stepped through and, suddenly, the cold just hit her.\n<tide-mark ref=\"k4\"/>"));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(turnOf(h)).not.toContain("tide-mark");
    expect(tokensIn(h).length).toBe(0);
  });

  test("an empty element is hidden as one piece, so its two tags stay together", async () => {
    const h = await armed(["ok"], {}, withBlock('She stepped through.\n<span class="tide-anchor" data-tide="k4"></span>\nAnd, suddenly, the cold just hit her.'));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(tokensIn(h).length).toBe(1);
  });

  test("so is one with _ in its name", async () => {
    const h = await armed(["ok"], {}, withBlock('She stepped through.\n<tide_pin data-tide="k4"></tide_pin>\nAnd, suddenly, the cold just hit her.'));
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(tokensIn(h).length).toBe(1);
  });

  test("one on its own line at the end is not sent, and stays after a rewrite that knows nothing of it", async () => {
    const cue = '<tide-cue scene="fog" light="dim"></tide-cue>';
    for (const tag of [cue, cue.replace(/tide-cue/g, "tidecue")]) {
      const h = await armed(["<refined>She stepped through and the cold hit her.</refined>"], {}, withBlock("She stepped through and, suddenly, the cold just hit her.\n\n" + tag));
      await h.ended({ chatId: "c1", messageId: "m2" });
      await wait(50);
      expect(tokensIn(h).length).toBe(0);
      expect(h.body("m2")).toBe("She stepped through and the cold hit her.\n\n" + tag);
    }
  });

  // The extension turns its block into an anchor right after the reply ends,
  // while the refine is out. The words are the same, so the refine is kept,
  // with the anchor in place of the block.
  const ANCHOR = '<span class="tide-anchor" data-tide="k4"></span>';
  test("the refine is kept when only that block changed while it was out", async () => {
    const h = host(withBlock(body), ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "She stepped through and, suddenly, the cold just hit her.\n" + ANCHOR),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("She stepped through and the cold hit her.\n" + ANCHOR);
  });

  test("and still dropped when the words changed as well", async () => {
    const h = host(withBlock(body), ["<refined>She stepped through and the cold hit her.</refined>"], {
      whileAsking: () => h.edit("m2", "Somebody else got here first.\n" + ANCHOR),
    });
    await h.front({ type: "set_settings", settings: RULES });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(50);
    expect(h.body("m2")).toBe("Somebody else got here first.\n" + ANCHOR);
    expect(h.skipped().join(" ")).toMatch(/changed while the rewrite/i);
  });
});

// Another extension can color dialogue with markup Lumiverse would show as
// text, and draw only the words inside in color. A selection holds those words
// alone, so it has to be found with the markup passed over, and the markup has
// to come back around the rewrite.
describe("selecting dialogue another extension colored", () => {
  const msgs = (text: string): Msg[] => [
    { id: "m0", role: "user", content: "hi" },
    { id: "m1", role: "assistant", content: text },
  ];
  const ask = (h: any) =>
    h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m1", picked: '"The tide turns at noon," she said.', ahead: "Mira leaned in. " });
  for (const [label, open, shut] of [
    ["an HTML font tag", '<font color="#5a8fd0">', "</font>"],
    ["a [color] mark", "[color=#5a8fd0]", "[/color]"],
    ["an escaped font tag", '&lt;font color="#5a8fd0"&gt;', "&lt;/font&gt;"],
    ["an escaped span with a color", '&lt;span style="color: #5a8fd0"&gt;', "&lt;/span&gt;"],
  ]) {
    const content = "Mira leaned in. " + open + '"The tide turns at noon,"' + shut + ' she said. "Be ready."';
    test(label + ": the selection is found and the color stays around the rewrite", async () => {
      const h = await armed(['<REFINED>[[AR1]]"The tide turns at midday,"[[AR2]] she whispered.</REFINED>'], {}, msgs(content));
      await ask(h);
      await wait(80);
      expect(h.writes.length).toBe(1);
      expect(h.writes[0].content).toBe("Mira leaned in. " + open + '"The tide turns at midday,"' + shut + ' she whispered. "Be ready."');
    });
    test(label + ": a rewrite that drops the color is not saved", async () => {
      const h = await armed(['<REFINED>"The tide turns at midday," she whispered.</REFINED>'], {}, msgs(content));
      await ask(h);
      await wait(80);
      expect(h.writes.length).toBe(0);
    });
  }

  test("a [color] mark typed as plain text and selected with it is still found as written", async () => {
    const h = await armed(["<REFINED>She wrote [color=#5a8fd0] on the card and smiled.</REFINED>"], { protectOn: false }, msgs("She wrote [color=#5a8fd0] on the card."));
    await h.front({ type: "refine_selection", requestId: "r", chatId: "c1", messageId: "m1", picked: "She wrote [color=#5a8fd0] on the card.", ahead: "" });
    await wait(80);
    expect(h.writes.length).toBe(1);
  });
});

// An impersonation writes the reader's side. As a draft it goes into the
// input box and makes no message, and as a message it is the reader's own.
// The automatic pass is for replies, so it leaves both alone, and never takes
// the newest reply in place of the draft.
describe("an impersonation is not a reply", () => {
  test("a draft in the input box refines nothing", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "", generationId: "g9", generationType: "impersonate", impersonateDraft: true });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.writes.length).toBe(0);
  });
  test("a message written as an impersonation is not refined either", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g9", generationType: "impersonate" });
    await wait(60);
    expect(h.asked.length).toBe(0);
    expect(h.writes.length).toBe(0);
  });
  test("an ordinary reply right after is still refined", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "", generationId: "g9", generationType: "impersonate", impersonateDraft: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g10", generationType: "normal" });
    await wait(60);
    expect(h.writes.length).toBe(1);
  });
});

// A tracker some cards print under every reply: a divider line, then the
// stats in a code fence. The rewrite is for the prose above it. The divider
// and the stats go to the model as kept pieces and come back as they were.
describe("a tracker under a divider and in a code fence", () => {
  const PROSE = '"Wren, the kettle will *not* stop whistling. Can you come fix it? It trusts you." *She sounds worn out.*';
  const TRACKER = "---\n```\nMood: Worn out \nThoughts: If she says yes... she is braver than me. \nTrust Level: 40%\nDoubt Level: 5%\n```";
  const msgs = (): Msg[] => [
    { id: "m0", role: "user", content: "hi" },
    { id: "m1", role: "assistant", content: PROSE + "\n\n" + TRACKER },
  ];
  test("the divider and the stats are kept as they were", async () => {
    const h = await armed(['<REFINED>"Wren, the kettle will *not* stop. Can you come fix it? It trusts you." *She sounds tired.*\n\n[[AR2]]\n[[AR1]]</REFINED>'], {}, msgs());
    await h.ended({ chatId: "c1", messageId: "m1", generationId: "g1" });
    await wait(80);
    const sent = JSON.stringify(h.asked[0].messages || []);
    expect(sent).not.toContain("Trust Level");
    expect(sent).not.toContain("\\n---\\n");
    expect(h.writes.length).toBe(1);
    expect(h.writes[0].content).toBe('"Wren, the kettle will *not* stop. Can you come fix it? It trusts you." *She sounds tired.*\n\n' + TRACKER);
  });
  test("a rewrite that drops the tracker is not saved", async () => {
    const h = await armed(['<REFINED>"Wren, the kettle will *not* stop. Can you come fix it?" *She sounds tired.*</REFINED>'], {}, msgs());
    await h.ended({ chatId: "c1", messageId: "m1", generationId: "g1" });
    await wait(80);
    expect(h.writes.length).toBe(0);
  });
});

describe("an impersonation says nothing to the panel", () => {
  test("no answer is sent, so a refine started by hand keeps its spinner", async () => {
    const h = await armed(["<REFINED>She stepped through and the cold hit her.</REFINED>"]);
    const before = (h.sent || []).length;
    await h.ended({ chatId: "c1", messageId: "", generationId: "g9", generationType: "impersonate", impersonateDraft: true });
    await wait(60);
    expect((h.sent || []).slice(before).filter((m: any) => m.type === "refine_stood_down").length).toBe(0);
  });
});

// A call that may have been charged for is not sent again. A provider charges
// from the moment the model starts writing, so an error after that point is
// paid for once already, and a second call would be paid for again.
describe("a call is only sent again when nothing of the answer came back", () => {
  const reply = "She stepped through and the cold hit her.";
  const before = () => chat().find((m: any) => m.id === "m2")!.content;

  test("a stream that breaks after text arrived is not sent again, and the reply is left as it was", async () => {
    const h = await armed([reply], { rateWaits: 2 }, chat(), {
      stream: true,
      streamFailFirst: { times: 1, why: "Lantern request failed (504): Gateway Timeout, retry after 0.05 seconds", after: 2 },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1400);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(before());
    const why = h.skipped().join(" ");
    expect(why).toContain("the connection broke after the model had started writing");
    expect(why).toContain("It was not sent again, since the model may already have started writing and the provider may have charged for it");
  });

  test("and it does not fall back to a plain call either", async () => {
    const h = await armed([reply], { rateWaits: 0 }, chat(), {
      stream: true,
      streamFailFirst: { times: 1, why: "terminated", after: 3 },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(before());
  });

  test("a stream that fails before its first piece, in a way waiting cannot fix, falls back to a plain call", async () => {
    const h = await armed([reply], { rateWaits: 2 }, chat(), {
      stream: true,
      streamFailFirst: { times: 1, why: "this connection cannot stream", after: 0 },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(400);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe(reply);
  });

  test("a 429 counts as before, even after text arrived, so it is waited out", async () => {
    const h = await armed([reply], { rateWaits: 2 }, chat(), {
      stream: true,
      streamFailFirst: { times: 1, why: "429 too many requests, retry after 0.05 seconds", after: 2 },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1400);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe(reply);
  });

  // A plain call hands back nothing until the whole answer is written, so
  // there is no way to see whether the model had started.
  test("a plain call that failed with a 504 is not sent again, and the Log says why", async () => {
    const h = await armed([reply], { rateWaits: 2 }, chat(), {
      failFirst: { times: 1, why: "Lantern request failed (504): Gateway Timeout, retry after 0.05 seconds" },
    });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(1400);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe(before());
    expect(h.skipped().join(" ")).toContain("It was not sent again, since the model may already have started writing");
  });

  for (const why of [
    "Lantern request failed (429): Rate limit reached, retry after 0.05 seconds",
    "Lantern request failed (503): Service Unavailable, retry after 0.05 seconds",
    "connect ECONNREFUSED 127.0.0.1:5001, retry after 0.05 seconds",
  ]) {
    test("a plain call turned away before the model read it is waited out: " + why.replace(/, retry after.*/, ""), async () => {
      const h = await armed([reply], { rateWaits: 2 }, chat(), { failFirst: { times: 1, why } });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
      await wait(1400);
      expect(h.asked.length).toBe(2);
      expect(h.body("m2")).toBe(reply);
    });
  }
});

// Fit the wait to the model. The rules and the numbers are the same in Auto
// Retry and Auto Foley.
describe("fitting the wait to the model", () => {
  const reply = ["She stepped through and the cold hit her."];
  const home = { id: "c-home", name: "Home", provider: "custom", api_url: "http://192.168.1.40:5001/v1", model: "local-model", is_default: false, reasoning_bindings: { settings: { apiReasoning: true, reasoningEffort: "high" } } };
  const waits = (h: any) =>
    h.sent.filter((m: any) => m.type === "refine_progress" && (m.stage === "asking" || m.stage === "thinking"));

  test("a local connection with high thinking is given ten times as long, and the panel is told why", async () => {
    const h = await armed(reply, { connectionId: "c-home", thinkingMode: "inherit", timeoutSecs: 120 }, chat(), { conns: [home] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    const said = waits(h);
    expect(said.length).toBeGreaterThan(0);
    expect(said[0].waitSecs).toBe(1200);
    expect(said[0].waitWhy).toBe("this call is given up to 20 minutes, since thinking is set to high and the model runs on your own computer or network");
  });

  test("Refine's own thinking level is used when it says how much", async () => {
    const h = await armed(reply, { connectionId: "c-fast", thinkingMode: "custom", thinkingEffort: "max", timeoutSecs: 100 });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(300);
    expect(waits(h)[0].waitWhy).toBe("this call is given up to 5 minutes, since thinking is set to max");
  });

  test("with thinking off, only the address counts", async () => {
    const h = await armed(reply, { connectionId: "c-home", thinkingMode: "off", timeoutSecs: 60 }, chat(), { conns: [home] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(300);
  });

  test("the default connection is the one read when none is picked", async () => {
    const h = await armed(reply, { thinkingMode: "off", timeoutSecs: 60 }, chat(), { conns: [Object.assign({}, home, { id: "c-home-default", is_default: true })] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(300);
  });

  test("a cloud connection with low thinking keeps the wait as it is, with nothing to say", async () => {
    const h = await armed(reply, { connectionId: "c-fast", thinkingMode: "custom", thinkingEffort: "low", timeoutSecs: 100 });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(100);
    expect(waits(h)[0].waitWhy).toBe("");
  });

  test("it is at most an hour, and 0 stays the full hour", async () => {
    let h = await armed(reply, { connectionId: "c-home", thinkingMode: "custom", thinkingEffort: "max", timeoutSecs: 600 }, chat(), { conns: [home] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(3600);
    h = await armed(reply, { connectionId: "c-home", thinkingMode: "inherit", timeoutSecs: 0 }, chat(), { conns: [home] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(0);
  });

  test("with Fit the wait to the model off, the wait is used as it is", async () => {
    const h = await armed(reply, { connectionId: "c-home", thinkingMode: "inherit", timeoutSecs: 120, waitFit: false }, chat(), { conns: [home] });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(waits(h)[0].waitSecs).toBe(120);
    expect(waits(h)[0].waitWhy).toBe("");
  });

  test("the backend gives up at the fitted wait, not the one typed in", async () => {
    const h = await armed(reply, { connectionId: "c-home", thinkingMode: "off", timeoutSecs: 5 }, chat(), { conns: [home], delays: [8000] });
    // Not awaited, since the call takes 8 seconds. The typed wait of 5 would
    // have stopped it by 6; the fitted wait of 25 does not.
    const done = h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(6000);
    expect(h.stoppedCalls.length).toBe(0);
    await done;
    expect(h.stoppedCalls.length).toBe(0);
  }, 15000);
});

describe("the thinking level starts at low", () => {
  test("the panel's default is low, and a reader still on medium is told", () => {
    const { CONFIG, MOVED_DEFAULTS } = __testing as any;
    expect(CONFIG.thinkingEffort).toBe("low");
    const row = MOVED_DEFAULTS.find((m: any) => m.key === "thinkingEffort");
    expect(row && row.was).toBe("medium");
    expect(row && row.needs).toEqual({ key: "thinkingMode", is: "custom" });
  });
});

// Word swaps: words and phrases replaced with no model call. They run on a new
// reply whether or not the automatic pass is on, and on every refine.
describe("word swaps", () => {
  const swapChat = (reply: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The gate stands open, and the road past it is dark." },
    { id: "m1", role: "user", content: "i walk through it" },
    { id: "m2", role: "assistant", content: reply },
  ];
  const swapsOn = (swaps: any[], over: any = {}) => ({ refineOn: false, swapOn: true, swaps, ...over });
  const run = async (reply: string, swaps: any[], over: any = {}, opts: any = {}) => {
    const h = await armed([], swapsOn(swaps, over), swapChat(reply), opts);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(60);
    return h;
  };

  // By hand: the swaps on any message, with no refine, even while the
  // automatic pass refines replies.
  test("a swap that finds a mark, a space and a word keeps the words apart", async () => {
    for (const [find, put, reply, want] of [
      [", friend.", "friend.", '"Good night, friend."', '"Good night friend."'],
      [", friend", "pal", '"Good night, friend, and good luck."', '"Good night pal, and good luck."'],
      ["\u2014 friend", "pal", '"Good night \u2014 friend."', '"Good night pal."'],
      // Nothing to keep apart: a mark goes in, or the mark was inside a word.
      [", friend", ", pal", '"Good night, friend."', '"Good night, pal."'],
      ["@", "a", "The c@t sat.", "The cat sat."],
      ["\uff0c \u670b\u53cb", "\u54e5", "\u665a\u5b89\uff0c \u670b\u53cb\u3002", "\u665a\u5b89\u54e5\u3002"],
    ]) {
      const h = await run(reply, [{ find, put, same: true, cut: "words" }]);
      expect(h.body("m2")).toBe(want);
    }
  });

  test("a word swap longer than 200 characters is used whole", async () => {
    const long = "The gate at the end of the road had been painted green once, then gray, then green again, and every coat was peeling now, in long curls that the wind lifted and dropped all night against the iron bars of it.";
    expect(long.length).toBeGreaterThan(200);
    const h = await run("Wren looked up. " + long, [{ find: long, put: "The gate was old.", same: true, cut: "words" }]);
    expect(h.body("m2")).toBe("Wren looked up. The gate was old.");
  });

  test("by hand, the swaps leave a reply Lumiverse is still writing, and say why", async () => {
    const swaps = [{ find: "jolt", put: "shiver", same: true }];
    const h = await armed([], { refineOn: false, swapOn: true, swaps }, swapChat("A jolt woke the gate."));
    h.started({ chatId: "c1", generationId: "g8", targetMessageId: "m2" });
    await h.front({ type: "swap_now", requestId: "s8", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe("A jolt woke the gate.");
    const got = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s8") || {};
    expect(got.ok).toBe(false);
    expect(String(got.why)).toContain("still being written");
  });

  test("by hand, the swaps run on the message named with no refine, and on the latest one with no id", async () => {
    const swaps = [{ find: "jolt", put: "shiver", same: true }];
    const chat = swapChat("A jolt woke the gate.").concat([
      { id: "m3", role: "user", content: "i wait" },
      { id: "m4", role: "assistant", content: "A jolt ran through her." },
    ]);
    const h = await armed(["Refined."], { refineOn: true, swapOn: true, swaps }, chat);
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe("A shiver woke the gate.");
    expect(h.body("m4")).toBe("A jolt ran through her.");
    expect(h.asked.length).toBe(0);
    const first = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s1");
    expect(first.ok).toBe(true);
    expect(first.messageId).toBe("m2");
    await h.front({ type: "swap_now", requestId: "s2", chatId: "c1" });
    await wait(60);
    expect(h.body("m4")).toBe("A shiver ran through her.");
    expect(h.asked.length).toBe(0);
  });

  test("by hand, a message with nothing to swap says so, and swaps that are off say so", async () => {
    const h = await armed([], swapsOn([{ find: "jolt", put: "shiver", same: true }]), swapChat("The road was dark."));
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1" });
    await wait(60);
    const none = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s1");
    expect(none.ok).toBe(false);
    expect(none.same).toBe(true);
    expect(none.why).toBe("there was nothing to swap or cut");
    const off = await armed([], { refineOn: false, swapOn: false }, swapChat("A jolt."));
    await off.front({ type: "swap_now", requestId: "s2", chatId: "c1" });
    await wait(60);
    const said = off.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s2");
    expect(said.ok).toBe(false);
    expect(said.why).toBe("word swaps, Cut filler and Fresh names are all switched off");
    expect(off.body("m2")).toBe("A jolt.");
  });

  test("by hand, a Cut filler call that failed says so each time, and the result is kept for a tab that was asleep", async () => {
    const limit = () => ({ status: 429, body: '{"error":"Rate limit exceeded: too many requests per minute"}' });
    const h = await armed([], { refineOn: false, fillerOn: true }, swapChat("Wren set the lamp down. Her breath caught. The wick took."), { jev: limit });
    for (const id of ["s1", "s2"]) {
      await h.front({ type: "swap_now", requestId: id, chatId: "c1" });
      await wait(80);
      const got = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === id);
      expect(got.ok).toBe(false);
      expect(got.same).toBeFalsy();
      expect(got.why).toMatch(/^Cut filler could not ask the Decision model, so the reply was left as it was: /);
      expect(got.why.split("could not ask").length).toBe(2);
    }
    await h.front({ type: "run_check", requestId: "k" });
    await wait(20);
    const check = h.sent.find((m: any) => m.type === "run_check" && m.requestId === "k");
    expect(check.ended.some((e: any) => e.msg.type === "swap_result" && e.msg.requestId === "s2")).toBe(true);
  });

  test("whole words only: jolt is swapped and jolted is left alone", async () => {
    const h = await run("A jolt ran through her, and she jolted awake.", [{ find: "jolt", put: "shiver", same: true }]);
    expect(h.body("m2")).toBe("A shiver ran through her, and she jolted awake.");
    expect(h.asked.length).toBe(0);
  });

  test("capitals are kept: a capital first letter, and all capitals", async () => {
    const h = await run("Jolt. Then another JOLT, and a jolt.", [{ find: "jolt", put: "shiver", same: true }]);
    expect(h.body("m2")).toBe("Shiver. Then another SHIVER, and a shiver.");
  });

  test("a name keeps its capital where the found word had none", async () => {
    const h = await run("the guard called her elara.", [{ find: "Elara", put: "Brindle", same: true }]);
    expect(h.body("m2")).toBe("the guard called her Brindle.");
  });

  test("with several choices, one of them is used", async () => {
    const h = await run("Elara waved.", [{ find: "Elara", put: "Brindle\nMaeve\nTolly", same: false }]);
    expect(["Brindle waved.", "Maeve waved.", "Tolly waved."]).toContain(h.body("m2"));
  });

  test("the same pick is kept in a chat, and a second name gets a different one", async () => {
    const swaps = [{ find: "Elara\nLyra", put: "Brindle\nMaeve", same: true }];
    const h = await run("Elara waved at Lyra.", swaps);
    const first = String(h.body("m2"));
    const m = /^(\w+) waved at (\w+)\.$/.exec(first);
    expect(m).not.toBeNull();
    expect(["Brindle", "Maeve"]).toContain(m![1]);
    expect(["Brindle", "Maeve"]).toContain(m![2]);
    expect(m![1]).not.toBe(m![2]);
    // The next reply in the chat, with the same two names.
    h.edit("m2", "Lyra laughed, and Elara did not.");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-next" });
    await wait(60);
    expect(h.body("m2")).toBe(m![2] + " laughed, and " + m![1] + " did not.");
    // Kept on the account, under the chat.
    const saved = h.perUser["u1:swap-picks.json"];
    expect(saved && saved.chats && saved.chats.c1 && saved.chats.c1.picks.elara).toBe(m![1]);
  });

  test("a deleted chat takes its picks with it", async () => {
    const h = await run("Elara waved.", [{ find: "Elara", put: "Brindle", same: true }]);
    expect(h.perUser["u1:swap-picks.json"].chats.c1).toBeTruthy();
    h.fire("CHAT_DELETED", { id: "c1" }, "u1");
    await wait(60);
    expect(h.perUser["u1:swap-picks.json"].chats.c1).toBeUndefined();
  });

  test("an empty replacement takes the words out with clean spacing", async () => {
    const swaps = [{ find: "barely above a whisper", put: "", same: true }];
    let h = await run("She said, barely above a whisper, that it was late.", swaps);
    expect(h.body("m2")).toBe("She said, that it was late.");
    h = await run("Barely above a whisper, she spoke.", swaps);
    expect(h.body("m2")).toBe("She spoke.");
    h = await run("He spoke barely above a whisper.", swaps);
    expect(h.body("m2")).toBe("He spoke.");
    h = await run("It was quiet, and very much barely above a whisper (almost).", swaps);
    expect(h.body("m2")).toBe("It was quiet, and very much (almost).");
  });

  test("a phrase is found across a line break", async () => {
    const h = await run("Her voice was barely above\na whisper.", [{ find: "barely above a whisper", put: "soft", same: true }]);
    expect(h.body("m2")).toBe("Her voice was soft.");
  });

  test("punctuation next to the word does not stop it", async () => {
    const h = await run('"Jolt," she said. (jolt) jolt! “jolt”', [{ find: "jolt", put: "start", same: true }]);
    expect(h.body("m2")).toBe('"Start," she said. (start) start! “start”');
  });

  test("curly and straight quotes match each other", async () => {
    const swaps = [{ find: "couldn't help but", put: "had to", same: true }];
    let h = await run("She couldn’t help but laugh.", swaps);
    expect(h.body("m2")).toBe("She had to laugh.");
    h = await run("She couldn't help but laugh.", [{ find: "couldn’t help but", put: "had to", same: true }]);
    expect(h.body("m2")).toBe("She had to laugh.");
  });

  test("a longer phrase wins over a word inside it, and nothing swapped is swapped again", async () => {
    const swaps = [
      { find: "whisper", put: "murmur", same: true },
      { find: "barely above a whisper", put: "softly", same: true },
      { find: "softly", put: "loudly", same: true },
    ];
    const h = await run("She spoke barely above a whisper, then in a whisper.", swaps);
    expect(h.body("m2")).toBe("She spoke softly, then in a murmur.");
  });

  test("the reply's thinking, code and tags are left alone", async () => {
    const h = await run(
      "<think>a jolt of an idea</think>A jolt hit. <span class=\"jolt\">jolt</span> `jolt`",
      [{ find: "jolt", put: "shiver", same: true }],
    );
    expect(h.body("m2")).toBe("<think>a jolt of an idea</think>A shiver hit. <span class=\"jolt\">shiver</span> `jolt`");
  });

  test("off, nothing is swapped", async () => {
    const h = await run("A jolt ran through her.", [{ find: "jolt", put: "shiver", same: true }], { swapOn: false });
    expect(h.body("m2")).toBe("A jolt ran through her.");
  });

  test("your own messages are left alone when only replies are refined", async () => {
    const h = await armed([], swapsOn([{ find: "walk", put: "stroll", same: true }], { refineSide: "replies" }));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m1" });
    await wait(60);
    expect(h.body("m1")).toBe("i walk through it");
  });

  test("a refine gets the swaps in the same write, and one Put it back undoes both", async () => {
    const h = await armed(["<REFINED>She stepped through, and a jolt of cold hit her.</REFINED>"], {
      swapOn: true,
      swaps: [{ find: "jolt", put: "shiver", same: true }],
    });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.body("m2")).toBe("She stepped through, and a shiver of cold hit her.");
    expect(h.writes.filter((w) => w.id === "m2").length).toBe(1);
    const said = h.sent.filter((m) => m.type === "refined").pop();
    expect(said.kind).toBe("refine");
    expect(said.swapped).toEqual(['"jolt" for "shiver"']);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("a swap on its own can be put back, and is not a swipe", async () => {
    const h = await run("A jolt ran through her.", [{ find: "jolt", put: "shiver", same: true }], { asSwipe: true });
    expect(h.body("m2")).toBe("A shiver ran through her.");
    const said = h.sent.filter((m) => m.type === "refined").pop();
    expect(said.kind).toBe("swap");
    expect(said.canUndo).toBe(true);
    expect(h.lastPatch("m2").swipes).toBeUndefined();
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.body("m2")).toBe("A jolt ran through her.");
  });

  test("a swap does not stop a refine asked for after it", async () => {
    const h = await run("A jolt ran through her.", [{ find: "jolt", put: "shiver", same: true }]);
    expect(h.body("m2")).toBe("A shiver ran through her.");
    await h.front({ type: "set_settings", settings: { ...RULES, swapOn: true, swaps: [{ find: "jolt", put: "shiver", same: true }] } });
    const before = h.asked.length;
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.asked.length).toBe(before + 1);
  });

  test("a reply Auto Retry is about to retry is not swapped", async () => {
    const h = await armed([], swapsOn([{ find: "jolt", put: "shiver", same: true }]), swapChat("A jolt ran through her."));
    await h.front({ type: "retry_pending", chatId: "c1" });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-retry" });
    await wait(60);
    expect(h.body("m2")).toBe("A jolt ran through her.");
  });

  test("with Ask before saving, a name is only kept for the chat once the rewrite is saved", async () => {
    const h = await armed(["<REFINED>Elara stepped through, and the cold hit her.</REFINED>"], {
      confirmBeforeSave: true,
      swapOn: true,
      swaps: [{ find: "Elara", put: "Brindle\nMaeve", same: true }],
    });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    const asked = h.sent.filter((m) => m.type === "confirm_refine").pop();
    expect(asked).toBeTruthy();
    const name = /^(\w+) stepped through/.exec(String(asked.after))![1];
    expect(["Brindle", "Maeve"]).toContain(name);
    // Not kept while the question is open, so a no leaves the chat's names alone.
    const before = h.perUser["u1:swap-picks.json"];
    expect(!before || !before.chats || !before.chats.c1).toBe(true);
    await h.front({ type: "apply_refine", requestId: "a", chatId: "c1", messageId: "m2", before: asked.before, after: asked.after });
    await wait(60);
    expect(h.body("m2")).toBe(asked.after);
    expect(h.perUser["u1:swap-picks.json"].chats.c1.picks.elara).toBe(name);
  });

  test("a reply with more swaps than stand-ins keeps the rest as it is, and nothing hidden leaks into it", async () => {
    const reply = Array(6300).fill("jolt").join(" ") + ".";
    const h = await run(reply, [{ find: "jolt", put: "shiver", same: true }]);
    const body = String(h.body("m2"));
    expect(/[\uE000-\uF8FF]/.test(body)).toBe(false);
    const words = body.replace(/\.$/, "").split(" ");
    expect(words.length).toBe(6300);
    expect(words.filter((w) => w === "shiver").length).toBe(0xf8ff - 0xe100 + 1);
    expect(words.slice(-10)).toEqual(Array(10).fill("jolt"));
    expect(h.sent.some((m) => m.type === "swap_trouble")).toBe(true);
  });

  test("a reply with more hidden parts than stand-ins gets no swaps at all", async () => {
    const reply = Array(6300).fill("`x`").join(" ") + " A jolt hit.";
    const h = await run(reply, [{ find: "jolt", put: "shiver", same: true }]);
    expect(h.body("m2")).toBe(reply);
    expect(h.sent.some((m) => m.type === "swap_trouble")).toBe(true);
  });

  test("with Ask before swapping, a reply's swaps wait for a yes, and the names are kept only then", async () => {
    const h = await run("Elara waved.", [{ find: "Elara", put: "Brindle\nMaeve", same: true }], { swapAsk: true });
    expect(h.body("m2")).toBe("Elara waved.");
    const asked = h.sent.filter((m) => m.type === "confirm_refine").pop();
    expect(asked && asked.kind).toBe("swap");
    expect(asked.swapped.length).toBe(1);
    const name = /^(\w+) waved\.$/.exec(String(asked.after))![1];
    const before = h.perUser["u1:swap-picks.json"];
    expect(!before || !before.chats || !before.chats.c1).toBe(true);
    await h.front({ type: "apply_refine", requestId: "a", chatId: "c1", messageId: "m2", before: asked.before, after: asked.after });
    await wait(60);
    expect(h.body("m2")).toBe(name + " waved.");
    expect(h.perUser["u1:swap-picks.json"].chats.c1.picks.elara).toBe(name);
    const saved = h.sent.filter((m) => m.type === "refined").pop();
    expect(saved.kind).toBe("swap");
  });

  test("with Ask before swapping, a refine that has swaps in it asks once, even with Ask before saving off", async () => {
    const h = await armed(["<REFINED>She stepped through, and a jolt of cold hit her.</REFINED>"], {
      swapOn: true,
      swapAsk: true,
      confirmBeforeSave: false,
      swaps: [{ find: "jolt", put: "shiver", same: true }],
    });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
    const asked = h.sent.filter((m) => m.type === "confirm_refine");
    expect(asked.length).toBe(1);
    expect(asked[0].kind).toBe("refine");
    expect(asked[0].swapped).toEqual(['"jolt" for "shiver"']);
    expect(asked[0].after).toBe("She stepped through, and a shiver of cold hit her.");
  });

  test("with Ask before swapping, a refine with no swaps in it is saved straight away", async () => {
    const h = await armed(["<REFINED>She stepped through, and the cold hit her.</REFINED>"], {
      swapOn: true,
      swapAsk: true,
      swaps: [{ find: "jolt", put: "shiver", same: true }],
    });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.body("m2")).toBe("She stepped through, and the cold hit her.");
    expect(h.sent.filter((m) => m.type === "confirm_refine").length).toBe(0);
  });

  test("a reroll Auto Retry adds gets its swaps", async () => {
    const h = await armed([], swapsOn([{ find: "jolt", put: "shiver", same: true }]), swapChat("A jolt ran through her."));
    await h.front({ type: "reroll_added", chatId: "c1", messageId: "m2", swipe: 1 });
    await wait(60);
    expect(h.body("m2")).toBe("A shiver ran through her.");
  });
});

// The order on a new reply, as docs/settings.md tells it: the refine, then
// Cut filler on the rewrite, then the word swaps, all in one write.
describe("the order on a new reply", () => {
  test("the example on the docs page", async () => {
    const reply = "Mara opened the gate and the hinges groaned. Her breath caught. She stepped into the yard, jaw tight.";
    const rewrite = "Mara pushed the gate open, and the hinges groaned. Her breath caught. She crossed into the yard, jaw tight.";
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The farm is dark tonight." },
      { id: "m1", role: "user", content: "i go to the yard" },
      { id: "m2", role: "assistant", content: reply },
    ];
    const asked: string[] = [];
    const jev = (_u: string, init: any) => {
      const body = JSON.parse(init.body);
      asked.push(body.state.reply);
      const answers: Record<string, any> = {};
      for (const id of Object.keys(body.questions))
        answers[id] = { type: "noul", noul: /Her breath caught/.test(body.questions[id].instructions) ? 0.95 : 0.1 };
      return { status: 200, body: JSON.stringify({ answers }) };
    };
    const h = await armed(
      ["<refined>" + rewrite + "</refined>"],
      { fillerOn: true, swapOn: true, swaps: [{ find: "jaw tight", put: "", same: true, cut: "end" }] },
      msgs,
      { jev: jev },
    );
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-order" });
    await wait(120);
    // Cut filler read the rewrite, not the reply as it came in.
    expect(asked).toEqual([rewrite]);
    expect(h.body("m2")).toBe("Mara pushed the gate open, and the hinges groaned. She crossed into the yard.");
    expect(h.writes.filter((w: any) => w.id === "m2").length).toBe(1);
    const said = h.sent.filter((m: any) => m.type === "refined").pop();
    expect(said.kind).toBe("refine");
    expect(said.swapped).toEqual(['"Her breath caught." cut as filler, 95% sure', '", jaw tight" for nothing']);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.body("m2")).toBe(reply);
  });
});

// Everything between two quotations taken out makes them one.
describe("dialogue is joined when what was between it is taken out", () => {
  const box: any = vm.createContext({ spindle: new Proxy({}, { get: () => new Proxy(() => {}, { get: () => () => {} }) }), console, setTimeout, clearTimeout });
  vm.runInContext(SRC, box);
  beforeEach(() => vm.runInContext("joinTalk = true", box));
  const cut = (text: string, find: string, how = "sentence") => box.swapWords(text, box.swapRulesFrom([{ find, cut: how }]), () => "", 100).text;
  const A = '<font color="#AABBCC">';
  const B = '<font color="#112233">';
  const Z = "</font>";
  test.each([
    ["the same color", `Orla set the jug down. ${A}"Cold out?"${Z} She rubbed her hands. ${A}"The pond froze."${Z}`, `Orla set the jug down. ${A}"Cold out? The pond froze."${Z}`],
    ["words cut short", `${A}"Freezin' out?"${Z} She rubbed her hands. ${A}"Nah, I'm fine. Pond ain't even froze."${Z}`, `${A}"Freezin' out? Nah, I'm fine. Pond ain't even froze."${Z}`],
    ["two sentences between", `"Cold out?" She rubbed her hands. She rubbed them twice. "The pond froze."`, `"Cold out? The pond froze."`],
    ["three quotations", `"Cold out?" She rubbed her hands. "Very." She rubbed them twice. "Come in."`, `"Cold out? Very. Come in."`],
    ["curly quotes", "\u201cCold out?\u201d She rubbed her hands. \u201cThe pond froze.\u201d", "\u201cCold out? The pond froze.\u201d"],
    ["asterisks", `*"Cold out?"* She rubbed her hands. *"The pond froze."*`, `*"Cold out? The pond froze."*`],
    ["color codes in brackets", `[color=#AABBCC]"Cold out?"[/color] She rubbed her hands. [color=#AABBCC]"The pond froze."[/color]`, `[color=#AABBCC]"Cold out? The pond froze."[/color]`],
    ["dots on both sides", `"I thought..." She rubbed her hands. "...that you left."`, `"I thought... that you left."`],
    ["a paragraph between two of one color", `${A}"Cold out?"${Z}\n\nShe rubbed her hands.\n\n${A}"The pond froze."${Z}\n\nThe wind rose.`, `${A}"Cold out? The pond froze."${Z}\n\nThe wind rose.`],
    ["the end of one paragraph", `${A}"Cold out,"${Z} Bram said. ${A}"The *whole* pond froze."${Z} He rubbed his hands.\n\n${A}"Bring the jug."${Z}`, `${A}"Cold out,"${Z} Bram said. ${A}"The *whole* pond froze. Bring the jug."${Z}`],
    ["the start of the next", `${A}"Cold out?"${Z}\n\nShe rubbed her hands. ${A}"The pond froze."${Z}`, `${A}"Cold out? The pond froze."${Z}`],
    ["both", `${A}"Cold out?"${Z} She rubbed her hands.\n\nShe rubbed them twice. ${A}"The pond froze."${Z}\n\n${B}"Very."${Z}`, `${A}"Cold out? The pond froze."${Z}\n\n${B}"Very."${Z}`],
    ["the color inside the marks", `"${A}Cold out?${Z}"\n\nShe rubbed her hands.\n\n"${A}The pond froze.${Z}"`, null],
    ["two paragraphs in color codes", `[color=#AABBCC]"Cold out?"[/color]\n\nShe rubbed her hands.\n\n[color=#AABBCC]"The pond froze."[/color]`, `[color=#AABBCC]"Cold out? The pond froze."[/color]`],
    ["two paragraphs in a span", `<span style="color:#AABBCC">"Cold out?"</span>\n\nShe rubbed her hands.\n\n<span style="color:#AABBCC">"The pond froze."</span>`, `<span style="color:#AABBCC">"Cold out? The pond froze."</span>`],
    ["the same name after", `"Cold out?" Bram rubbed his hands. "The pond froze," said Bram.`, `"Cold out? The pond froze," said Bram.`],
  ] as Array<[string, string, string | null]>)("joined: %s", (_n, text, want) => {
    if (want) expect(cut(text, "rubbed")).toBe(want);
    else expect(cut(text, "rubbed").split("\n").length).toBe(1);
  });
  test.each([
    ["two colors", `${A}"Cold out?"${Z} She rubbed her hands. ${B}"The pond froze."${Z}`, `${A}"Cold out?"${Z} ${B}"The pond froze."${Z}`],
    ["something still between", `"Cold out?" She rubbed her hands. She sat. "The pond froze."`, `"Cold out?" She sat. "The pond froze."`],
    ["another name after", `"Cold out?" Bram rubbed his hands. "The pond froze," said Orla.\n\nShe looked at Bram.`, `"Cold out?" "The pond froze," said Orla.\n\nShe looked at Bram.`],
    ["one name before and another after", `Bram waved. "Cold out?" She rubbed her hands. "You are late," said Orla.`, `Bram waved. "Cold out?" "You are late," said Orla.`],
    ["he before and she between", `He set the jug down. "Cold out?" She rubbed her hands. "The pond froze."`, `He set the jug down. "Cold out?" "The pond froze."`],
    ["two paragraphs with no color", `"Cold out?"\n\nShe rubbed her hands.\n\n"The pond froze."`, `"Cold out?"\n\n"The pond froze."`],
    ["two paragraphs in italics", `*"Cold out?"*\n\nShe rubbed her hands.\n\n*"The pond froze."*`, `*"Cold out?"*\n\n*"The pond froze."*`],
    ["two paragraphs in bold", `<b>"Cold out?"</b>\n\nShe rubbed her hands.\n\n<b>"The pond froze."</b>`, `<b>"Cold out?"</b>\n\n<b>"The pond froze."</b>`],
    ["two paragraphs in two colors", `${A}"Cold out?"${Z}\n\nShe rubbed her hands.\n\n${B}"The pond froze."${Z}`, `${A}"Cold out?"${Z}\n\n${B}"The pond froze."${Z}`],
    ["two paragraphs with nothing taken out", `${A}"Cold out?"${Z}\n\n${A}"The pond froze."${Z}\n\nShe rubbed her hands.\n\nThe wind rose.`, `${A}"Cold out?"${Z}\n\n${A}"The pond froze."${Z}\n\nThe wind rose.`],
    ["a paragraph still between", `${A}"Cold out?"${Z} She rubbed her hands.\n\nThe wind rose.\n\n${A}"The pond froze."${Z}`, `${A}"Cold out?"${Z}\n\nThe wind rose.\n\n${A}"The pond froze."${Z}`],
    ["a scene break still between", `${A}"Cold out?"${Z} She rubbed her hands.\n\n---\n\n${A}"The pond froze."${Z}`, `${A}"Cold out?"${Z}\n\n---\n\n${A}"The pond froze."${Z}`],
    ["a scene break of asterisks", `${A}"Cold out?"${Z} She rubbed her hands.\n\n***\n\n${A}"The pond froze."${Z}`, `${A}"Cold out?"${Z}\n\n***\n\n${A}"The pond froze."${Z}`],
    ["one color for two people", `Bram waved. ${A}"Cold out?"${Z}\n\nShe rubbed her hands.\n\n${A}"You are late,"${Z} said Orla.`, `Bram waved. ${A}"Cold out?"${Z}\n\n${A}"You are late,"${Z} said Orla.`],
    ["side by side already", `"Cold out?" "Very." She rubbed her hands.`, `"Cold out?" "Very."`],
  ])("left apart: %s", (_n, text, want) => {
    expect(cut(text, "rubbed")).toBe(want);
  });
  test.each([
    [`"The pond froze," she said. "Bring the jug."`, `"The pond froze. Bring the jug."`],
    [`"If the pond froze," she said, "bring the jug."`, `"If the pond froze, bring the jug."`],
    [`${A}"Cold out?"${Z} she said. ${A}"Bring the jug."${Z}`, `${A}"Cold out? Bring the jug."${Z}`],
  ])("a speech tag taken out of %s", (text, want) => {
    expect(cut(text, "she said", "words")).toBe(want);
  });
  test.each([
    [`${A}"The pond froze,"${Z} she said.\n\n${A}"Bring the jug."${Z}`, `${A}"The pond froze. Bring the jug."${Z}`],
    [`${A}"The pond froze,"${Z} she said.\n\n---\n\n${A}"Bring the jug."${Z}`, `${A}"The pond froze."${Z}\n\n---\n\n${A}"Bring the jug."${Z}`],
    [`"The pond froze," she said.\n\n"Bring the jug."`, `"The pond froze."\n\n"Bring the jug."`],
  ])("a speech tag taken out at the end of a paragraph: %s", (text, want) => {
    expect(cut(text, "she said", "words")).toBe(want);
  });
  test("two titles stay two when the word between them goes", () => {
    expect(cut(`She read "Low Tide" and "The Pond" twice.`, "and", "words")).toBe(`She read "Low Tide" "The Pond" twice.`);
  });
  test.each([
    [`"Cold out?" She rubbed her hands. "The pond froze."`, "rubbed", "sentence", `"Cold out?" "The pond froze."`],
    [`"The pond froze," she said. "Bring the jug."`, "she said", "words", `"The pond froze." "Bring the jug."`],
    [`"If the pond froze," she said, "bring the jug."`, "she said", "words", `"If the pond froze," "bring the jug."`],
    [`${A}"Cold out?"${Z} she said. ${A}"Bring the jug."${Z}`, "she said", "words", `${A}"Cold out?"${Z} ${A}"Bring the jug."${Z}`],
    [`"The pond froze," she said.`, "she said", "words", `"The pond froze."`],
    ["\u201cThe pond froze,\u201d she said. Orla sat.", "she said", "words", "\u201cThe pond froze.\u201d Orla sat."],
    [`She called it "the pond" softly.`, "softly", "words", `She called it "the pond".`],
  ])("with the switch off, %s stays in its own quotation marks, with no marks left over", (text, find, how, want) => {
    vm.runInContext("joinTalk = false", box);
    expect(cut(text, find, how)).toBe(want);
  });
  test("a word taken out at the end of the first one does not leave it without a period", () => {
    const rules = box.swapRulesFrom([{ find: ", friend", cut: "words" }, { find: "she said", cut: "words" }]);
    expect(box.swapWords(`"Bring the jug, friend," she said. "Hurry."`, rules, () => "", 100).text).toBe(`"Bring the jug. Hurry."`);
  });
});

// Cut filler: the Decision model is asked about each sentence of a new reply
// in one call, and the sentences it is sure enough are filler are taken out.
describe("Cut filler", () => {
  const REPLY = "Bram lit the stove in the cold kitchen. His pulse quickened. The kettle ticked as it warmed on the iron ring. A long moment passed.";
  const chat = (reply = REPLY): Msg[] => [
    { id: "m0", role: "assistant", content: "The house is quiet tonight." },
    { id: "m1", role: "user", content: "i put the kettle on" },
    { id: "m2", role: "assistant", content: reply },
  ];
  // Sure about two sentences, and not the others.
  const sure: Record<string, number> = { "pulse quickened": 0.97, "long moment passed": 0.93 };
  const answer = (init: any) => {
    const body = JSON.parse(init.body);
    const answers: Record<string, any> = {};
    for (const id of Object.keys(body.questions)) {
      const q = String(body.questions[id].instructions);
      const hit = Object.keys(sure).find((k) => q.includes(k));
      answers[id] = { type: "noul", noul: hit ? sure[hit] : 0.1 };
    }
    return { status: 200, body: JSON.stringify({ answers: answers, model: "test-model" }) };
  };
  // The questions about whole sentences. A question about the end of one
  // has an id of its own, starting with "e".
  const sentenceIds = (h: any): string[] => Object.keys(h.jevCalls[0].body.questions).filter((id) => id[0] === "s");
  const run = async (over: any = {}, reply = REPLY, jev: any = (_u: string, init: any) => answer(init)) => {
    const h = await armed([], { refineOn: false, fillerOn: true, ...over }, chat(reply), { jev: jev });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(80);
    return h;
  };

  test("the sentences it is sure enough about go, in one call, and the Log says how sure", async () => {
    const h = await run({ fillerCutMax: 100 });
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring.");
    expect(h.jevCalls.length).toBe(1);
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.kind).toBe("swap");
    expect(said.swapped).toEqual(['"His pulse quickened." cut as filler, 97% sure', '"A long moment passed." cut as filler, 93% sure']);
    expect(said.canUndo).toBe(true);
  });

  test("a sentence cut from between two parts of dialogue joins them only with its switch on", async () => {
    const said = 'Bram lit the stove. "Cold out?" His pulse quickened. "The pond froze over."';
    expect((await run({ fillerCutMax: 100 }, said)).body("m2")).toBe('Bram lit the stove. "Cold out?" "The pond froze over."');
    const swapped = { fillerOn: false, swapOn: true, swapCutMax: 100, swaps: [{ find: "pulse quickened", put: "", same: true, cut: "sentence" }] };
    expect((await run(swapped, said)).body("m2")).toBe('Bram lit the stove. "Cold out?" "The pond froze over."');
    expect((await run({ ...swapped, joinTalk: true }, said)).body("m2")).toBe('Bram lit the stove. "Cold out? The pond froze over."');
    const h = await run({ fillerCutMax: 100, joinTalk: true }, said);
    expect(h.body("m2")).toBe('Bram lit the stove. "Cold out? The pond froze over."');
    expect(h.sent.find((x: any) => x.type === "refined").swapped).toEqual(['"His pulse quickened." cut as filler, 97% sure']);
  });

  test("with a refine, Cut filler and word swaps work on the rewrite, in the same write, after the refine's own checks", async () => {
    const rewrite = "Bram lit the stove in the cold kitchen. His pulse quickened. The kettle ticked as it heated on the iron ring. A long moment went by.";
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"], // The reader's own message has "kettle", which Leave words from your last
    // message would keep, so it is off here.
    { fillerOn: true, fillerCutMax: 100, swapOn: true, swapYours: false, swaps: [{ find: "kettle", put: "pot", same: true }] }, chat(), { jev: (_u: string, init: any) => answer(init) });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The pot ticked as it heated on the iron ring. A long moment went by.");
    expect(h.writes.filter((w: any) => w.id === "m2").length).toBe(1);
    // The Decision model is asked about the rewrite, not the reply it replaced.
    const asked = Object.values(h.jevCalls[0].body.questions).map((q: any) => String(q.instructions)).join("\n");
    expect(asked).toContain("The kettle ticked as it heated on the iron ring.");
    expect(asked).not.toContain("A long moment passed.");
    const said = h.sent.filter((m: any) => m.type === "refined").pop();
    expect(said.kind).toBe("refine");
    expect(said.swapped).toEqual(['"His pulse quickened." cut as filler, 97% sure', '"kettle" for "pot"']);
  });

  test("with Leave dialogue alone off, a cut sentence leaves the quote mark of a quote that goes on", async () => {
    const sure = (table: Record<string, number>) => (_u: string, init: any) => {
      const body = JSON.parse(init.body);
      const answers: Record<string, any> = {};
      for (const id of Object.keys(body.questions)) {
        const q = String(body.questions[id].instructions);
        const hit = id[0] === "s" && Object.keys(table).find((k) => q.includes(k));
        answers[id] = { type: "noul", noul: hit ? table[hit] : 0.1 };
      }
      return { status: 200, body: JSON.stringify({ answers }) };
    };
    const over = { fillerCutMax: 100, fillerTalk: false };
    // The first sentence of the quote goes, and its opening mark stays.
    let h = await run(over, 'Odo set the lamp down. <font color="#9ad">"Mm, so warm. Hold the lantern steady, Tamsin."</font>', sure({ "so warm": 0.9 }));
    expect(h.body("m2")).toBe('Odo set the lamp down. <font color="#9ad">"Hold the lantern steady, Tamsin."</font>');
    // The last sentence goes, and its closing mark stays.
    h = await run(over, 'Odo set the lamp down. "Hold the lantern steady, Tamsin. Mm, so warm." She did.', sure({ "so warm": 0.9 }));
    expect(h.body("m2")).toBe('Odo set the lamp down. "Hold the lantern steady, Tamsin." She did.');
    // A whole quote in one sentence goes with both marks.
    h = await run(over, 'Odo set the lamp down. "Mm, so warm." She held the lantern.', sure({ "so warm": 0.9 }));
    expect(h.body("m2")).toBe("Odo set the lamp down. She held the lantern.");
    // Curly quotes too.
    h = await run(over, "Odo set the lamp down. \u201cMm, so warm. Hold the lantern, Tamsin.\u201d", sure({ "so warm": 0.9 }));
    expect(h.body("m2")).toBe("Odo set the lamp down. \u201cHold the lantern, Tamsin.\u201d");
  });

  test("a sentence wrapped in tags from outside is asked about, without the tags, and goes with them", async () => {
    const reply = '<i>Bram lit the stove in the cold kitchen.</i> <i>His pulse quickened.</i> <font color="#fc8">"Is the kettle on? The kettle ticked."</font>';
    const h = await run({ fillerCutMax: 100, fillerTalk: false }, reply);
    const asked = Object.values(h.jevCalls[0].body.questions).map((q: any) => String(q.instructions));
    expect(asked.some((q) => q.includes('"His pulse quickened."'))).toBe(true);
    // The last sentence of the colored dialogue, without the </font> after it.
    expect(asked.some((q) => q.includes("The kettle ticked.") && !q.includes("font"))).toBe(true);
    expect(asked.join("\n")).not.toContain("<i>");
    expect(h.body("m2")).toBe('<i>Bram lit the stove in the cold kitchen.</i> <font color="#fc8">"Is the kettle on? The kettle ticked."</font>');
  });

  test("each question holds its sentence where {{sentence}} is, and the reply is sent with it", async () => {
    const h = await run();
    const body = h.jevCalls[0].body;
    expect(body.state.reply).toBe(REPLY);
    const qs = Object.values(body.questions).map((q: any) => q.instructions);
    // Four sentences, and the end "as it warmed on the iron ring".
    expect(qs.length).toBe(5);
    expect(qs[1]).toBe(
      'This sentence from `reply` is filler: "His pulse quickened."\nFiller is a stock line about the body or a pause, like a held breath or a lingering glance. A line that repeats an earlier sentence in `reply` is filler too. `reply` reads the same without it.',
    );
  });

  test("a question of your own without {{sentence}} has the sentence added at the end", async () => {
    const h = await run({ fillerCheck: "`sentence` is padding." });
    const qs = Object.values(h.jevCalls[0].body.questions).map((q: any) => q.instructions);
    expect(qs[1]).toBe('`sentence` is padding.\n"His pulse quickened."');
  });

  test("the cut line: a sentence under it stays", async () => {
    const h = await run({ fillerOver: 95, fillerCutMax: 100 });
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring. A long moment passed.");
  });

  test("the limit: the surest goes first, and the rest stays", async () => {
    const h = await run({ fillerCutMax: 20 });
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring. A long moment passed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped[1]).toBe("1 more sentence was left in, so that no more than 20% of the reply is taken out");
  });

  // The example in docs/filler.md, with every setting left as it starts.
  test("the example on the docs page", async () => {
    const h = await run();
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring. A long moment passed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual([
      '"His pulse quickened." cut as filler, 97% sure',
      "1 more sentence was left in, so that no more than 30% of the reply is taken out",
    ]);
  });

  test("Leave dialogue alone: a sentence with dialogue is not asked about", async () => {
    const reply = 'Bram lit the stove. "His pulse quickened," she read aloud. A long moment passed.';
    let h = await run({ fillerCutMax: 100 }, reply);
    expect(sentenceIds(h).length).toBe(2);
    expect(h.body("m2")).toBe('Bram lit the stove. "His pulse quickened," she read aloud.');
    h = await run({ fillerCutMax: 100, fillerTalk: false }, reply);
    expect(sentenceIds(h).length).toBe(3);
  });

  test("a reply is never emptied", async () => {
    sure["bram lit"] = 0.99;
    try {
      const reply = "His pulse quickened. A long moment passed.";
      const h = await run({ fillerCutMax: 100, fillerOver: 50 }, reply, (_u: string, init: any) => {
        const body = JSON.parse(init.body);
        const answers: Record<string, any> = {};
        for (const id of Object.keys(body.questions)) answers[id] = { type: "noul", noul: 0.99 };
        return { status: 200, body: JSON.stringify({ answers }) };
      });
      expect(h.body("m2")).toBe(reply);
    } finally {
      delete sure["bram lit"];
    }
  });

  test("a Decision model that cannot be asked leaves the reply as it was, and says why in plain words", async () => {
    const h = await run({}, REPLY, () => ({ status: 401, body: '{"error":"no"}' }));
    expect(h.body("m2")).toBe(REPLY);
    const trouble = h.sent.find((x: any) => x.type === "swap_trouble");
    expect(trouble.why).toMatch(/^Cut filler could not ask the Decision model, so the reply was left as it was: the second model could not be asked: Provider answered 401/);
    // No Decision connection set up at all.
    const none = await run({}, REPLY, null);
    const why = none.sent.find((x: any) => x.type === "swap_trouble").why;
    expect(why).toMatch(/no default Decision connection/);
  });

  // The note on what the limit left in sits in the same list as the swaps,
  // and is neither a swap nor a cut.
  test("the note on what the limit left in is not counted as a word swap", async () => {
    const h = await run({ fillerCutMax: 20, swapOn: true, swapAsk: true, swaps: [{ find: "zebra", put: "horse" }] });
    expect(h.sent.filter((x: any) => x.type === "confirm_refine").length).toBe(0);
    expect(h.body("m2")).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring. A long moment passed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.what).toEqual({ kind: "swap", mine: false, words: 0, cuts: 1, names: 0 });
  });

  // With Leave dialogue alone off, a sentence with dialogue is asked about,
  // but its end never is, since the end could take the closing quote.
  test("an end with a closing quote in it is never cut", async () => {
    const reply = '"We row now," Pell said. Juno lit the stove in the cold galley.';
    const endsOnly = (_u: string, init: any) => {
      const answers: Record<string, any> = {};
      for (const id of Object.keys(JSON.parse(init.body).questions)) answers[id] = { type: "noul", noul: id[0] === "e" ? 0.99 : 0.1 };
      return { status: 200, body: JSON.stringify({ answers }) };
    };
    const h = await run({ fillerTalk: false, fillerCutMax: 100 }, reply, endsOnly);
    expect(h.body("m2")).toBe(reply);
  });

  // Japanese ends a sentence with its own full stop and no space, and marks
  // dialogue with corner brackets.
  test("Japanese sentences are found, and dialogue in corner brackets is left alone", async () => {
    const reply = "\u300c\u884c\u3053\u3046\u300d\u3068\u5f7c\u306f\u8a00\u3063\u305f\u3002\u9577\u3044\u6642\u9593\u304c\u904e\u304e\u305f\u3002\u706f\u308a\u304c\u6d88\u3048\u305f\u3002";
    const h = await run({ fillerCutMax: 100 }, reply, allSure());
    expect(askedAbout(h).length).toBe(2);
    expect(h.body("m2").startsWith("\u300c\u884c\u3053\u3046\u300d\u3068\u5f7c\u306f\u8a00\u3063\u305f\u3002")).toBe(true);
  });

  test("an end inside its own markup is cut with the markup", async () => {
    const endsOnly = (_u: string, init: any) => {
      const answers: Record<string, any> = {};
      for (const id of Object.keys(JSON.parse(init.body).questions)) answers[id] = { type: "noul", noul: id[0] === "e" ? 0.99 : 0.1 };
      return { status: 200, body: JSON.stringify({ answers }) };
    };
    const reply = "Juno lit the stove in the galley, **her pulse racing**. Pell watched the door from the bench.";
    const h = await run({ fillerCutMax: 100 }, reply, endsOnly);
    expect(h.body("m2")).toBe("Juno lit the stove in the galley. Pell watched the door from the bench.");
  });

  test("Ask before cutting holds the cuts for a yes, and names them", async () => {
    const h = await run({ fillerCutMax: 100, fillerAsk: true });
    expect(h.body("m2")).toBe(REPLY);
    const ask = h.sent.find((x: any) => x.type === "confirm_refine");
    expect(ask.kind).toBe("swap");
    expect(ask.cuts).toBe(2);
    expect(ask.after).toBe("Bram lit the stove in the cold kitchen. The kettle ticked as it warmed on the iron ring.");
  });

  test("off, the Decision model is not asked", async () => {
    const h = await run({ fillerOn: false });
    expect(h.jevCalls.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
  });

  // The sentences a reply was split into, as the questions name them.
  const askedAbout = (h: any): string[] =>
    sentenceIds(h).map((id) => JSON.parse(String(h.jevCalls[0].body.questions[id].instructions).match(/filler: ("(?:[^"\\]|\\.)*")/)![1]));
  const allSure = () => (_u: string, init: any) => {
    const answers: Record<string, any> = {};
    for (const id of Object.keys(JSON.parse(init.body).questions)) answers[id] = { type: "noul", noul: 0.99 };
    return { status: 200, body: JSON.stringify({ answers }) };
  };

  test("a speech tag belongs to its quote, so it is never asked about or cut", async () => {
    const reply = 'Bram lit the stove. "Is the kettle on?" asked Coll. "Is it hot yet?" Coll asked. His pulse quickened.';
    const h = await run({ fillerCutMax: 100, fillerOver: 50 }, reply, allSure());
    expect(askedAbout(h)).toEqual(["Bram lit the stove.", "His pulse quickened."]);
    expect(h.body("m2")).toBe('"Is the kettle on?" asked Coll. "Is it hot yet?" Coll asked.');
  });

  test("a sentence of its own after a quote is still asked about", async () => {
    const h = await run({}, '"Is the kettle on?" Coll lit the stove under it. A long moment passed.');
    expect(askedAbout(h)).toEqual(["Coll lit the stove under it.", "A long moment passed."]);
  });

  // The end of a sentence: the model answers each sentence question and each
  // end question from its own table, found by a piece of the sentence.
  const ENDS = "Bram set the kettle on the iron ring, his jaw tight. The water began to tick as it warmed.";
  // The second call's questions, about what is left of a sentence, use the
  // third table when one is given, and the sentence table otherwise.
  const byKind = (whole: Record<string, number>, ends: Record<string, number>, rest?: Record<string, number>) => (_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const answers: Record<string, any> = {};
    for (const id of Object.keys(body.questions)) {
      const q = String(body.questions[id].instructions);
      const table = id[0] === "e" ? ends : id[0] === "r" && rest ? rest : whole;
      const hit = Object.keys(table).find((k) => q.includes(k));
      answers[id] = { type: "noul", noul: hit ? table[hit] : 0.1 };
    }
    return { status: 200, body: JSON.stringify({ answers }) };
  };

  test("the end of a sentence goes when the model is sure it is filler, and the rest stays", async () => {
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({}, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual(['"his jaw tight" cut from the end of a sentence as filler, 90% sure']);
  });

  test("the question about an end names the end and the whole sentence", async () => {
    const h = await run({}, ENDS, byKind({}, {}));
    const qs = h.jevCalls[0].body.questions;
    expect(Object.keys(qs)).toEqual(["s0", "e0", "s1", "e1"]);
    expect(qs.e1.instructions).toContain('filler: "as it warmed"');
    expect(qs.e0.instructions).toBe(
      'The end of this sentence from `reply` is filler: "his jaw tight"\nThe whole sentence is "Bram set the kettle on the iron ring, his jaw tight."\nFiller is a stock line about the body or a pause, like a held breath or a lingering glance. The sentence reads the same without its end.',
    );
  });

  test("an end after and or but is asked about too, and needs two words before it", async () => {
    const h = await run({}, "Bram nodded and his pulse quickened. Coll, eyes wide. The water ticked.", byKind({}, {}));
    const qs = h.jevCalls[0].body.questions;
    expect(Object.keys(qs)).toEqual(["s0", "e0", "s1", "s2"]);
    expect(qs.e0.instructions).toContain('filler: "and his pulse quickened"');
  });

  // An end that starts at "and" takes the comma in front of it, so no
  // comma is left before the period.
  test("a comma before and or but goes with the end", async () => {
    const h = await run({ fillerCutMax: 100 }, "Wren shut the ledger, and her hands went still for a moment. The lamp hissed.", byKind({}, { "shut the ledger": 0.9 }));
    expect(h.body("m2")).toBe("Wren shut the ledger. The lamp hissed.");
    expect(h.jevCalls[0].body.questions.e0.instructions).toContain('filler: "and her hands went still for a moment"');
  });

  test("the panel's built-in questions are the ones the backend sends", async () => {
    // The panel shows its own copy of each built-in question, so a reader
    // who never opens the box is still sent the text the box shows.
    const { FILLER_CHECK, FILLER_END_CHECK } = __testing as any;
    const h = await run({}, ENDS, byKind({}, {}));
    const qs = h.jevCalls[0].body.questions;
    const sentence = JSON.stringify("Bram set the kettle on the iron ring, his jaw tight.");
    expect(qs.s0.instructions).toBe(FILLER_CHECK.split("{{sentence}}").join(sentence));
    expect(qs.e0.instructions).toBe(FILLER_END_CHECK.split("{{sentence}}").join(sentence).split("{{end}}").join(JSON.stringify("his jaw tight")));
  });

  test("an end sure enough to go goes alone, even when the whole sentence is sure enough too", async () => {
    // "jaw tight" is only in the whole sentence, so what is left once the end
    // goes is not scored as filler.
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({ "jaw tight": 0.95 }, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
  });

  test("before an end goes, what is left of the sentence is asked about in a second call", async () => {
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({}, { "iron ring": 0.9 }));
    expect(h.jevCalls.length).toBe(2);
    expect(Object.keys(h.jevCalls[1].body.questions)).toEqual(["r0"]);
    const { FILLER_CHECK } = __testing as any;
    expect(h.jevCalls[1].body.questions.r0.instructions).toBe(FILLER_CHECK.split("{{sentence}}").join(JSON.stringify("Bram set the kettle on the iron ring.")));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
  });

  test("when what is left is still filler, the whole sentence goes if it was sure enough", async () => {
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({ "iron ring": 0.95 }, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe("The water began to tick as it warmed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped[0]).toMatch(/cut as filler, 95% sure$/);
  });

  test("when what is left is still filler and the whole sentence was not sure enough, the sentence stays", async () => {
    // Only the shortened sentence ends in 'iron ring."'.
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({ 'iron ring."': 0.9 }, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe(ENDS);
    // Beside a cut, the Log names the end that stayed.
    const reply = ENDS + " His pulse quickened.";
    const h2 = await run({ fillerCutMax: 100 }, reply, byKind({ 'iron ring."': 0.9, "pulse quickened": 0.9 }, { "iron ring": 0.9 }));
    expect(h2.body("m2")).toBe(ENDS);
    const said = h2.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toContain('"his jaw tight" was left in: what was left of the sentence was still filler, and the whole sentence was not sure enough to go');
  });

  test("with Check what is left of the sentence off, an end goes on the first call alone", async () => {
    const h = await run({ fillerCutMax: 100, fillerEndRecheck: false }, ENDS, byKind({ 'iron ring."': 0.9 }, { "iron ring": 0.9 }));
    expect(h.jevCalls.length).toBe(1);
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
  });

  test("a second call that fails leaves the ends to go as the first call said", async () => {
    let n = 0;
    const first = byKind({}, { "iron ring": 0.9 });
    const h = await run({ fillerCutMax: 100 }, ENDS, (u: string, init: any) => (++n === 1 ? first(u, init) : { status: 500, body: "the model is busy" }));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped.some((l: string) => /could not be checked, so each end was cut or kept by the first answer/.test(l))).toBe(true);
  });

  test("a sentence sure enough to go goes whole when its end is not", async () => {
    const h = await run({ fillerCutMax: 100 }, ENDS, byKind({ "iron ring": 0.95 }, { "iron ring": 0.3 }));
    expect(h.body("m2")).toBe("The water began to tick as it warmed.");
  });

  // The second example in docs/filler.md, with every setting left as it starts.
  test("the end example on the docs page", async () => {
    const reply = "Bram hung his coat by the door, his heart racing. The road outside was empty.";
    const h = await run({}, reply, byKind({ "coat by the door": 0.45 }, { "his heart racing": 0.72 }, { "coat by the door": 0.2 }));
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["s0", "e0", "s1"]);
    expect(Object.keys(h.jevCalls[1].body.questions)).toEqual(["r0"]);
    expect(h.jevCalls[1].body.questions.r0.instructions).toContain('"Bram hung his coat by the door."');
    expect(h.body("m2")).toBe("Bram hung his coat by the door. The road outside was empty.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual(['"his heart racing" cut from the end of a sentence as filler, 72% sure']);
  });

  test("an end has its own line, 60 by default", async () => {
    let h = await run({ fillerCutMax: 100 }, ENDS, byKind({}, { "iron ring": 0.62 }));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring. The water began to tick as it warmed.");
    h = await run({ fillerCutMax: 100, fillerEndOver: 70 }, ENDS, byKind({}, { "iron ring": 0.62 }));
    expect(h.body("m2")).toBe(ENDS);
  });

  test("Trim the end of a sentence off: no end is asked about", async () => {
    const h = await run({ fillerCutMax: 100, fillerEnds: false }, ENDS, byKind({}, { "iron ring": 0.9 }));
    expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["s0", "s1"]);
    expect(h.body("m2")).toBe(ENDS);
  });

  test("a question of your own about an end without {{end}} has the end added at the end", async () => {
    const h = await run({ fillerEndCheck: "`end` is padding." }, ENDS, byKind({}, {}));
    expect(h.jevCalls[0].body.questions.e0.instructions).toBe('`end` is padding.\n"his jaw tight"');
  });

  test("an end counts toward the limit", async () => {
    const h = await run({ fillerCutMax: 5 }, ENDS, byKind({}, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe(ENDS);
  });

  test("an end left in by the limit, beside a cut, is named in the Log", async () => {
    const reply = "Bram set the kettle on the iron ring, his jaw tight. His pulse quickened. The water began to tick as it warmed on the ring.";
    const h = await run({ fillerCutMax: 20 }, reply, byKind({ "pulse quickened": 0.97 }, { "iron ring": 0.9 }));
    expect(h.body("m2")).toBe("Bram set the kettle on the iron ring, his jaw tight. The water began to tick as it warmed on the ring.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual([
      '"His pulse quickened." cut as filler, 97% sure',
      "1 more end of a sentence was left in, so that no more than 20% of the reply is taken out",
    ]);
  });

  test("a title such as Dr. does not end a sentence", async () => {
    const h = await run({}, "Dr. Vance lit the stove for Mrs. Ash, e.g. the small one. A long moment passed.");
    expect(askedAbout(h)).toEqual(["Dr. Vance lit the stove for Mrs. Ash, e.g. the small one.", "A long moment passed."]);
  });
});

describe("a title before a name", () => {
  const box: any = vm.createContext({ spindle: new Proxy({}, { get: () => new Proxy(() => {}, { get: () => () => {} }) }), console, setTimeout, clearTimeout });
  vm.runInContext(SRC, box);
  const says = (text: string, name = "Tessmer") => box.titleSex(text, [text.indexOf(name)]);
  const doubt = (text: string, name = "Tessmer") => box.nameDoubt(text, "", name, text.indexOf(name), text.indexOf(name) + name.length, new Set());

  test("says a woman or a man, in English and seven more languages", () => {
    for (const t of ["They asked Lady Tessmer.", "They asked Mrs. Tessmer.", "Abrió la señora Tessmer.", "Entró Doña Tessmer.", "A senhora Tessmer sorriu.", "Le regard de madame Tessmer.", "Mlle Tessmer sourit.", "Dann kam Frau Tessmer.", "La signora Tessmer rise.", "Toen kwam mevrouw Tessmer.", "Weszła pani Tessmer."]) expect([t, says(t)]).toEqual([t, "woman"]);
    for (const t of ["They asked Sir Tessmer.", "Abrió el señor Tessmer.", "Entró el Sr. Tessmer.", "O senhor Tessmer sorriu.", "Le regard de monsieur Tessmer.", "Dann kam Herr Tessmer.", "Il signor Tessmer rise.", "Toen kwam meneer Tessmer."]) expect([t, says(t)]).toEqual([t, "man"]);
  });

  test("an everyday word before a name is not a title", () => {
    for (const t of ["She lifted the pan Tessmer had left.", "It was his father Tessmer feared.", "Then Tessmer left.", "Tessmer left.", "Herr Tessmer und Frau Tessmer."]) {
      const starts = [...t.matchAll(/Tessmer/g)].map((m) => m.index!);
      expect([t, box.titleSex(t, starts)]).toEqual([t, ""]);
    }
  });

  test("is not taken for part of a longer name", () => {
    expect(doubt("Dann kam Frau Tessmer herein.")).toBe(false);
    expect(doubt("They asked Lady Tessmer.")).toBe(false);
    expect(doubt("They sailed to Port Tessmer.")).toBe(true);
  });
});

describe("Fresh names", () => {
  // The pool the built backend picks from, read out of it, so a check can
  // say which list a new name came from.
  const POOL: Record<string, Record<string, string[]>> = (() => {
    const at = SRC.indexOf("const NAME_POOL");
    const end = SRC.indexOf("// NAME_POOL END", at);
    if (at < 0 || end < 0) return {};
    const raw = new Function(SRC.slice(at, end).replace(/^const NAME_POOL[^=]*=/, "return ") )() as Record<string, Record<string, string>>;
    const out: Record<string, Record<string, string[]>> = {};
    for (const k of Object.keys(raw)) {
      out[k] = {};
      for (const l of Object.keys(raw[k])) out[k][l] = String(raw[k][l]).split("|").filter(Boolean);
    }
    return out;
  })();
  const namesChat = (reply: string, before: Msg[] = []): Msg[] => [
    { id: "m0", role: "assistant", content: "The ferry bell rang over the gray water." },
    ...before,
    { id: "m1", role: "user", content: "i buy a ticket" },
    { id: "m2", role: "assistant", content: reply },
  ];
  // The Decision model's answers, by the name in each question: what it is,
  // and which tradition fits it.
  const decide = (what: Record<string, string>, from: Record<string, string>) => (_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const answers: Record<string, any> = {};
    for (const id of Object.keys(body.questions)) {
      const q = String(body.questions[id].instructions);
      const table = id.indexOf("what_") === 0 ? what : from;
      const hit = Object.keys(table).find((k) => q.includes('"' + k + '"'));
      answers[id] = { type: "choice", choice: hit ? table[hit] : "", probabilities: {}, confidence: 0.9 };
    }
    return { status: 200, body: JSON.stringify({ answers: answers, model: "test-model" }) };
  };
  const run = async (messages: Msg[], jev: any, over: any = {}) => {
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model", ...over }, messages, { jev: jev });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(80);
    return h;
  };
  const newName = (h: any, before: string, after: string) => {
    const body = String(h.body("m2"));
    expect(body.startsWith(before)).toBe(true);
    expect(body.endsWith(after)).toBe(true);
    return body.slice(before.length, body.length - after.length);
  };

  test("the pool has every tradition, each with first names for women and men, family names and places", () => {
    for (const k of Object.keys(POOL)) {
      expect(POOL[k].f.length).toBeGreaterThan(30);
      expect(POOL[k].m.length).toBeGreaterThan(30);
      expect(POOL[k].ff.length).toBeGreaterThanOrEqual(30);
      expect(POOL[k].places.length).toBeGreaterThan(30);
    }
    expect(Object.keys(POOL).length).toBe(34);
  });

  test("a new stock name gets a first name from the tradition and the kind the Decision model picked, in one call", async () => {
    const h = await run(namesChat("A woman named Elara waved from the dock."), decide({ Elara: "woman" }, { Elara: "japanese" }));
    const got = newName(h, "A woman named ", " waved from the dock.");
    expect(POOL.japanese.f).toContain(got);
    expect(h.jevCalls.length).toBe(1);
    const body = h.jevCalls[0].body;
    expect(body.state.reply).toBe("A woman named Elara waved from the dock.");
    expect(Object.keys(body.questions)).toEqual(["what_0", "from_0"]);
    expect(body.questions.what_0.type).toBe("choice");
    expect(Object.keys(body.questions.what_0.criteria)).toEqual(["woman", "man", "person", "woman_family", "man_family", "family", "place", "other"]);
    expect(body.questions.from_0.criteria.japanese).toBe("Japanese");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual(['"Elara" for "' + got + '". Fresh names: the first name of a woman, new in this chat, from Japanese names']);
    // Kept for the chat, one pick for each name.
    const picks = h.perUser["u1:swap-picks.json"].chats.c1.picks;
    expect(picks["name:elara"]).toBe(got);
    expect(Object.keys(picks)).toEqual(["name:elara"]);
  });

  test("each question holds the name where {{name}} is", async () => {
    const h = await run(namesChat("Kael lifted the rope."), decide({ Kael: "man" }, { Kael: "nordic" }));
    const qs = h.jevCalls[0].body.questions;
    expect(qs.what_0.instructions.split("\n")[0]).toBe('In `reply`, "Kael" is a name that has not come up before. What does it name?');
    expect(qs.from_0.instructions.startsWith('Which naming tradition fits "Kael" in `reply`?')).toBe(true);
  });

  test("a stock name the chat already used is left alone, and nothing is asked", async () => {
    const h = await run(
      namesChat("Elara waved from the dock.", [{ id: "mx", role: "assistant", content: "Elara counted the coins twice." }]),
      decide({ Elara: "woman" }, { Elara: "french" }),
    );
    expect(h.body("m2")).toBe("Elara waved from the dock.");
    expect(h.jevCalls.length).toBe(0);
  });

  test("a stock name the reader wrote is theirs, and is left alone", async () => {
    const h = await run(
      namesChat("Lyra waved from the dock.", [{ id: "mu", role: "user", content: "my sister Lyra comes too" }]),
      decide({ Lyra: "woman" }, { Lyra: "french" }),
    );
    expect(h.body("m2")).toBe("Lyra waved from the dock.");
    expect(h.jevCalls.length).toBe(0);
  });

  test("the same stock name later in the chat gets the same new name, with no new call", async () => {
    const h = await run(namesChat("Elara waved."), decide({ Elara: "woman" }, { Elara: "italian" }));
    const got = newName(h, "", " waved.");
    // The model writes the stock name again, in a reply of its own.
    h.edit("m2", "Elara laughed.");
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe(got + " laughed.");
    expect(h.jevCalls.length).toBe(1);
  });

  test("a word with no capital letter is not a name, and stays", async () => {
    const h = await run(namesChat("A raven sat on the rail, and Raven watched it."), decide({ Raven: "woman" }, { Raven: "english" }));
    const body = String(h.body("m2"));
    expect(body.startsWith("A raven sat on the rail, and ")).toBe(true);
    expect(body).not.toContain("Raven ");
  });

  test("a name the Decision model says is not a name here stays", async () => {
    const h = await run(namesChat("Nova Scotia was a long way off."), decide({ Nova: "other" }, { Nova: "english" }));
    expect(h.body("m2")).toBe("Nova Scotia was a long way off.");
    expect(h.jevCalls.length).toBe(1);
  });

  test("a first and a family name side by side are one person: one tradition, a first name and a family name", async () => {
    const h = await run(namesChat("Elias Thorne tipped his hat. Thorne was late."), decide({ "Elias Thorne": "man" }, { "Elias Thorne": "german" }));
    const qs = h.jevCalls[0].body.questions;
    expect(Object.keys(qs)).toEqual(["what_0", "from_0"]);
    const body = String(h.body("m2"));
    const m = /^(\S+) (\S+) tipped his hat\. (\S+) was late\.$/.exec(body)!;
    expect(m).toBeTruthy();
    expect(POOL.german.m).toContain(m[1]);
    expect(POOL.german.ff).toContain(m[2]);
    expect(m[3]).toBe(m[2]);
  });

  test("a place keeps the word that says what kind of place it is", async () => {
    const h = await run(namesChat("Past the Whispering Woods lay Eldoria."), decide({ "Whispering Woods": "place", Eldoria: "place" }, { "Whispering Woods": "irish", Eldoria: "irish" }));
    const m = /^Past the (.+) Woods lay (.+)\.$/.exec(String(h.body("m2")))!;
    expect(m).toBeTruthy();
    expect(POOL.irish.places).toContain(m[1]);
    expect(POOL.irish.places).toContain(m[2]);
  });

  test("a word swap of the reader's own for a stock name wins", async () => {
    const h = await run(namesChat("Kira waved."), decide({ Kira: "woman" }, { Kira: "korean" }), {
      swapOn: true,
      swaps: [{ find: "Kira", put: "Odette", same: true }],
    });
    expect(h.body("m2")).toBe("Odette waved.");
    expect(h.jevCalls.length).toBe(0);
  });

  test("the traditions not ticked are not offered", async () => {
    const h = await run(namesChat("Kael waved."), decide({ Kael: "man" }, { Kael: "finnish" }), { namesFrom: { japanese: false, finnish: true } });
    const offered = Object.keys(h.jevCalls[0].body.questions.from_0.criteria);
    expect(offered).not.toContain("japanese");
    expect(offered).toContain("finnish");
    expect(offered.length).toBe(33);
  });

  // Models write in-story profiles and badges in code. A name there is the
  // same person as in the prose, so it gets the same new name, in capitals
  // where it was written in capitals.
  describe("a name inside code", () => {
    const named = async (reply: string) => {
      const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model" }, namesChat(reply), { jev: decide({ "Kael Thorne": "man", "Lyra Thorne": "woman" }, { "Kael Thorne": "irish", "Lyra Thorne": "irish" }) });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
      await wait(80);
      return h.body("m2");
    };
    test("is changed with the rest of the reply, in capitals where it was in capitals", async () => {
      const out = await named("Kael Thorne waved from the dock.\n\n`KAEL THORNE ✨ Ferryman (Late)`\n\nThorne laughed.");
      expect(out).not.toMatch(/kael|thorne/i);
      const [, first, family] = out.match(/^(\S+) (\S+) waved/) || [];
      expect(out).toContain("`" + first.toUpperCase() + " " + family.toUpperCase() + " ✨ Ferryman (Late)`");
      expect(out).toContain("\n\n" + family + " laughed.");
    });
    test("is changed in a table, a tracker line and a drawn box too", async () => {
      const out = await named("Kael Thorne waved from the dock.\n\n| Ferry | Pilot |\n| --- | --- |\n| Dawn run | Kael Thorne |\n\n📜 A note signed by Thorne\n\n║ PILOT: KAEL THORNE ║");
      expect(out).not.toMatch(/kael|thorne/i);
      const [, first, family] = out.match(/^(\S+) (\S+) waved/) || [];
      expect(out).toContain("| Dawn run | " + first + " " + family + " |");
      expect(out).toContain("📜 A note signed by " + family);
      expect(out).toContain("║ PILOT: " + first.toUpperCase() + " " + family.toUpperCase() + " ║");
    });
    test("is changed in a block in an extra thinking tag, such as a tracker", async () => {
      const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model", thinkTags: "ferry_state" }, namesChat("Kael Thorne waved from the dock.\n\n<ferry_state>\n<pilot>Kael Thorne</pilot>\n</ferry_state>"), { jev: decide({ "Kael Thorne": "man" }, { "Kael Thorne": "irish" }) });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
      await wait(80);
      const out = h.body("m2");
      expect(out).not.toMatch(/kael|thorne/i);
      const [, first, family] = out.match(/^(\S+) (\S+) waved/) || [];
      expect(out).toContain("<pilot>" + first + " " + family + "</pilot>");
    });
    test("is not changed in a link or a tag", async () => {
      const out = await named("Kael Thorne waved. [The ferry log](https://ferry.example.org/kael-thorne) <span title=\"Kael Thorne\">pilot</span>");
      expect(out).toContain("https://ferry.example.org/kael-thorne");
      expect(out).toContain('<span title="Kael Thorne">');
      expect(out).not.toMatch(/^Kael Thorne waved/);
    });
    test("with Ask before giving new names on, the new names wait for a yes", async () => {
      const h = await armed([], { refineOn: false, namesOn: true, namesAsk: true, namesBy: "model" }, namesChat("Kael Thorne waved from the dock."), { jev: decide({ "Kael Thorne": "man" }, { "Kael Thorne": "irish" }) });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
      await wait(80);
      expect(h.body("m2")).toBe("Kael Thorne waved from the dock.");
      const ask = h.sent.find((x: any) => x.type === "confirm_refine");
      expect(ask.kind).toBe("swap");
      expect(ask.after).not.toMatch(/Kael|Thorne/);
    });
    test("is changed when it is only inside code", async () => {
      const out = await named("She slid the card across.\n\n```\nNAME: Lyra Thorne\nROLE: Archivist\n```");
      expect(out).not.toMatch(/lyra|thorne/i);
      expect(out).toMatch(/```\nNAME: \S+ \S+\nROLE: Archivist\n```$/);
    });
  });

  // A stock name the story already holds was given on purpose, such as a
  // main character's name, and is left alone wherever it is written.
  describe("a name the story already holds is left alone", () => {
    const left = async (reply: string, opts: any, msgs?: any[], over: any = {}) => {
      const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model", ...over }, msgs || namesChat(reply), { jev: decide({ Kael: "man", Oakhaven: "place", Vesper: "woman", Thorne: "man_family", Lyra: "woman" }, { Kael: "irish", Oakhaven: "irish", Vesper: "irish", Thorne: "irish", Lyra: "irish" }), ...opts });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
      await wait(80);
      return h;
    };
    test("the name the reply is posted under, in its first reply", async () => {
      const msgs = [
        { id: "m1", role: "user", content: "i knock" },
        { id: "m2", role: "assistant", name: "Lyra", content: "Lyra opened the door." },
      ];
      const h = await left("", {}, msgs);
      expect(h.body("m2")).toBe("Lyra opened the door.");
      expect(h.jevCalls.length).toBe(0);
    });
    test("a group member who has not spoken yet", async () => {
      const h = await left("Thorne waits by the boats.", { group: true, cards: { ch2: { name: "Thorne", description: "A boatwright." } } });
      expect(h.body("m2")).toBe("Thorne waits by the boats.");
      expect(h.jevCalls.length).toBe(0);
    });
    test("a name far down a long card", async () => {
      const h = await left("Kael waved.", { cards: { ch1: { ...CARD, description: "The river is wide. ".repeat(3000) + "Her brother Kael keeps the toll." } } });
      expect(h.body("m2")).toBe("Kael waved.");
      expect(h.jevCalls.length).toBe(0);
    });
    test("a name in the card's alternate greetings", async () => {
      const h = await left("Kael waved.", { cards: { ch1: { ...CARD, alternate_greetings: ["Rain again.", "Kael is late with the boat."] } } });
      expect(h.body("m2")).toBe("Kael waved.");
    });
    test("an entry of the chat's lorebook that is not active", async () => {
      const h = await left("The road to Oakhaven is closed.", { chatMeta: { chat_world_book_ids: ["b1"] }, books: { b1: [{ key: ["river"], content: "Oakhaven sits where the river bends." }] } });
      expect(h.body("m2")).toBe("The road to Oakhaven is closed.");
    });
    test("an entry of a global lorebook, as a key", async () => {
      const h = await left("Vesper laughed.", { globalBooks: ["g1"], books: { g1: [{ key: ["Vesper"], content: "A singer in the old town." }] } });
      expect(h.body("m2")).toBe("Vesper laughed.");
    });
    test("an entry of the card's own lorebook, past the first page", async () => {
      const many = Array.from({ length: 450 }, (_, i) => ({ content: "Entry " + i }));
      many.push({ content: "Thorne built the mill." });
      const h = await left("Thorne waved.", { cards: { ch1: { ...CARD, extensions: { world_book_ids: ["cb"] } } }, books: { cb: many } });
      expect(h.body("m2")).toBe("Thorne waved.");
    });
    test("the chat's own note", async () => {
      const h = await left("Kael waved.", { chatMeta: { author_note: "Kael is the ferryman's son. Keep him shy." } });
      expect(h.body("m2")).toBe("Kael waved.");
    });
    test("the persona's description", async () => {
      const h = await left("Lyra waved.", { personaText: "Raised by an aunt, Lyra Hale." });
      expect(h.body("m2")).toBe("Lyra waved.");
    });
    test("a card that cannot be read changes no name, and is said once", async () => {
      const msgs = [
        { id: "m1", role: "user", content: "i knock" },
        { id: "m2", role: "assistant", name: "Lyra", content: "Lyra waved at Kael." },
      ];
      const h = await left("", { cardFail: "Permission denied: characters" }, msgs);
      expect(h.body("m2")).toBe("Lyra waved at Kael.");
      const told = h.sent.filter((x: any) => x.type === "swap_trouble");
      expect(told.length).toBe(1);
      expect(told[0].why).toBe("Fresh names could not read the character card, so no name was changed. Check that Auto Refine has the Characters and World Books permissions under Extensions.");
    });
    test("a lorebook that cannot be read changes no name either", async () => {
      const h = await left("Kael waved.", { chatMeta: { chat_world_book_ids: ["b1"] }, booksFail: "Permission denied: world_books" });
      expect(h.body("m2")).toBe("Kael waved.");
      const told = h.sent.filter((x: any) => x.type === "swap_trouble");
      expect(told.length).toBe(1);
      expect(told[0].why.startsWith("Fresh names could not read the lorebooks, so no name was changed.")).toBe(true);
    });
  });

  test("by hand, a Fresh names call that failed says so in its own words", async () => {
    const limit = () => ({ status: 429, body: '{"error":"Rate limit exceeded: too many requests per minute"}' });
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model" }, namesChat("Elara waved."), { jev: limit });
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1" });
    await wait(80);
    const got = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s1");
    expect(got.ok).toBe(false);
    expect(got.why).toMatch(/^Fresh names could not ask the Decision model, so no new name was given: /);
  });

  // Each card has a button that runs its own one of the three. The others stay
  // out of it while they are on, and are not asked about either.
  test("by hand, one of the three on its own leaves the other two out, and each can be put back", async () => {
    const reply = "Elara set the lamp down on the long table. Her breath caught. A jolt woke the gate at the end of the yard.";
    const settings = { refineOn: false, namesOn: true, namesBy: "free", fillerOn: true, swapOn: true, swaps: [{ find: "jolt", put: "shiver", same: true }] };
    const filler = (_u: string, init: any) => {
      const asked = JSON.parse(init.body).questions;
      const answers = Object.fromEntries(Object.keys(asked).map((k) => [k, { type: "noul", noul: String(asked[k].instructions).includes("breath caught") ? 0.96 : 0.1 }]));
      return { status: 200, body: JSON.stringify({ answers: answers, model: "test-model" }) };
    };
    const by = async (h: any, id: string, only: any) => {
      await h.front({ type: "swap_now", requestId: id, chatId: "c1", only: only });
      await wait(80);
      return h.sent.find((m: any) => m.type === "swap_result" && m.requestId === id);
    };
    const h = await armed([], settings, namesChat(reply), { jev: filler });
    const one = await by(h, "s1", "swaps");
    expect(one.ok).toBe(true);
    expect(one.only).toBe("swaps");
    expect(h.body("m2")).toBe(reply.replace("jolt", "shiver"));
    expect(h.jevCalls.length).toBe(0);
    const again = await by(h, "s2", "swaps");
    expect(again.why).toBe("there was nothing to swap");
    const two = await by(h, "s3", "names");
    expect(two.ok).toBe(true);
    expect(h.body("m2")).not.toContain("Elara");
    expect(h.body("m2")).toContain(" set the lamp down on the long table. Her breath caught. A shiver woke the gate at the end of the yard.");
    expect(h.jevCalls.length).toBe(0);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.body("m2")).toBe(reply);
    // Cut filler asks, and neither the swap nor the name is changed.
    await by(h, "s4", "filler");
    expect(h.jevCalls.length).toBe(1);
    expect(h.body("m2")).toBe("Elara set the lamp down on the long table. A jolt woke the gate at the end of the yard.");
  });

  // The card has a label for each part that changed the text, worked out from
  // these counts. Every mix of the three is run on its own and with a refine.
  test("the card is told which of the three made each change, and which did not", async () => {
    const reply = "Elara set the lamp down on the long table. Her breath caught. A jolt woke the gate at the end of the yard.";
    const filler = (_u: string, init: any) => {
      const asked = JSON.parse(init.body).questions;
      const answers = Object.fromEntries(Object.keys(asked).map((k) => [k, { type: "noul", noul: String(asked[k].instructions).includes("breath caught") ? 0.96 : 0.1 }]));
      return { status: 200, body: JSON.stringify({ answers: answers, model: "test-model" }) };
    };
    for (const refineOn of [false, true])
      for (let mix = 0; mix < 8; mix++) {
        const [swapOn, fillerOn, namesOn] = [!!(mix & 1), !!(mix & 2), !!(mix & 4)];
        if (!refineOn && !mix) continue;
        const asked = refineOn ? ["<REFINED>" + reply.replace("set the lamp down", "put the lamp") + "</REFINED>"] : [];
        const h = await armed(asked, { refineOn, swapOn, fillerOn, namesOn, namesBy: "free", swaps: [{ find: "jolt", put: "shiver", same: true }] }, namesChat(reply), { jev: filler });
        await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
        await wait(80);
        const told = h.sent.filter((x: any) => x.type === "refined").pop();
        const say = JSON.stringify({ refineOn, swapOn, fillerOn, namesOn });
        expect(say + JSON.stringify(told && told.what)).toBe(
          say + JSON.stringify({ kind: refineOn ? "refine" : "swap", mine: false, words: swapOn ? 1 : 0, cuts: fillerOn ? 1 : 0, names: namesOn ? 1 : 0 }),
        );
      }
  });

  test("two of the three run one after the other are both named, as one press puts both back", async () => {
    const reply = "Elara set the lamp down. A jolt woke the gate at the end of the yard.";
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "free", swapOn: true, swaps: [{ find: "jolt", put: "shiver", same: true }] }, namesChat(reply));
    for (const only of ["swaps", "names"]) {
      await h.front({ type: "swap_now", requestId: "s-" + only, chatId: "c1", only: only });
      await wait(60);
    }
    const [first, second] = h.sent.filter((x: any) => x.type === "refined");
    expect(first.what).toEqual({ kind: "swap", mine: false, words: 1, cuts: 0, names: 0 });
    expect(second.before).toBe(reply);
    expect(second.what).toEqual({ kind: "swap", mine: false, words: 1, cuts: 0, names: 1 });
    // The Log is told of the second run alone.
    expect(second.did).toEqual({ kind: "swap", mine: false, words: 0, cuts: 0, names: 1 });
    // The list after a reload says the same.
    await h.front({ type: "list_undoable", requestId: "l" });
    await wait(40);
    expect(h.sent.find((x: any) => x.type === "undoable_list" && x.requestId === "l").list[0].what).toEqual(second.what);
  });

  test("swaps after Take it out do not say the prompt ran", async () => {
    const h = await armed([], { refineOn: false, swapOn: true, swaps: [{ find: "jolt", put: "shiver", same: true }] }, namesChat("The bell rang twice. A jolt woke the gate at the end of the yard."));
    await h.front({ type: "snip_selection", requestId: "n", chatId: "c1", messageId: "m2", picked: "The bell rang twice.", ahead: "" });
    await wait(60);
    await h.front({ type: "swap_now", requestId: "s", chatId: "c1", only: "swaps" });
    await wait(60);
    const told = h.sent.filter((x: any) => x.type === "refined").pop();
    expect(told.after).toBe("A shiver woke the gate at the end of the yard.");
    expect(told.before).toBe("The bell rang twice. A jolt woke the gate at the end of the yard.");
    expect(told.what).toEqual({ kind: "snip", mine: false, words: 1, cuts: 0, names: 0 });
  });

  test("a new name past the 40 lines the list holds is still named", async () => {
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "free", swapOn: true, swaps: [{ find: "lantern", put: "lamp", same: true }] }, namesChat("Elara counted. " + "One lantern swung. ".repeat(45)));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(80);
    const told = h.sent.find((x: any) => x.type === "refined");
    expect(told.swapped.length).toBe(40);
    expect(told.what).toEqual({ kind: "swap", mine: false, words: 45, cuts: 0, names: 1 });
  });

  test("a yes keeps the counts the question had", async () => {
    const h = await armed([], { refineOn: false, namesOn: true, namesAsk: true, namesBy: "free" }, namesChat("Elara set the lamp down."));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(80);
    const asked = h.sent.find((x: any) => x.type === "confirm_refine");
    expect([asked.words, asked.cuts, asked.names]).toEqual([0, 0, 1]);
    await h.front({ type: "apply_refine", requestId: "y", chatId: "c1", messageId: "m2", before: asked.before, after: asked.after });
    await wait(60);
    expect(h.sent.find((x: any) => x.type === "refined").what).toEqual({ kind: "swap", mine: false, words: 0, cuts: 0, names: 1 });
  });

  test("by hand, filler the limit left in says so, and not that there was none", async () => {
    const filler = (_u: string, init: any) => {
      const asked = JSON.parse(init.body).questions;
      return { status: 200, body: JSON.stringify({ answers: Object.fromEntries(Object.keys(asked).map((k) => [k, { type: "noul", noul: 0.96 }])), model: "test-model" }) };
    };
    const h = await armed([], { refineOn: false, fillerOn: true, fillerCutMax: 5 }, namesChat("Her breath caught. A long moment passed."), { jev: filler });
    for (const only of ["filler", undefined]) {
      await h.front({ type: "swap_now", requestId: "s-" + only, chatId: "c1", only: only });
      await wait(80);
      const got = h.sent.find((m: any) => m.type === "swap_result" && m.requestId === "s-" + only);
      expect(got.why).toBe("Cut filler left 2 sentences in, so that no more than 5% of the reply is taken out");
    }
  });

  test("by hand, one that is switched off says so and changes nothing while another is on", async () => {
    const h = await armed([], { refineOn: false, namesOn: false, fillerOn: false, swapOn: true, swaps: [{ find: "jolt", put: "shiver", same: true }] }, namesChat("Elara felt a jolt."));
    for (const [id, only, why] of [["s1", "filler", "Cut filler is switched off"], ["s2", "names", "Fresh names is switched off"]]) {
      await h.front({ type: "swap_now", requestId: id, chatId: "c1", only: only });
      await wait(40);
      expect(h.sent.find((m: any) => m.type === "swap_result" && m.requestId === id).why).toBe(why);
    }
    expect(h.body("m2")).toBe("Elara felt a jolt.");
  });

  test("Fresh names on its own leaves a name one of your word swaps covers", async () => {
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "free", swapOn: true, swaps: [{ find: "Elara", put: "Bridie", same: true }] }, namesChat("Elara waved."));
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1", only: "names" });
    await wait(60);
    expect(h.body("m2")).toBe("Elara waved.");
    await h.front({ type: "swap_now", requestId: "s2", chatId: "c1", only: "swaps" });
    await wait(60);
    expect(h.body("m2")).toBe("Bridie waved.");
  });

  test("a refine of part of a reply changes no name, so one name never gets two", async () => {
    const msgs = namesChat("Elara smiled at the clerk. Elara walked to the door.");
    const h = await armed(["<REFINED>Elara walked to the door, slow.</REFINED>"], { namesOn: true, namesBy: "model" }, msgs, { jev: decide({ Elara: "woman" }, { Elara: "french" }) });
    await h.front({ type: "refine_selection", requestId: "s", chatId: "c1", messageId: "m2", picked: "Elara walked to the door.", ahead: "Elara smiled at the clerk. " });
    await wait(80);
    expect(h.body("m2")).toBe("Elara smiled at the clerk. Elara walked to the door, slow.");
    expect(h.jevCalls.length).toBe(0);
  });

  test("a name joined to a lowercase word by a hyphen is part of that word, and an ending such as -san stays with the name", async () => {
    const h = await run(namesChat("Raven shouted from the bow. Raven-dark sails filled above pitch-Raven decks."), decide({ Raven: "woman" }, { Raven: "english" }));
    const body = String(h.body("m2"));
    expect(body.endsWith(" shouted from the bow. Raven-dark sails filled above pitch-Raven decks.")).toBe(true);
    expect(body.startsWith("Raven ")).toBe(false);
    const k = await run(namesChat("Kenji bowed. Kenji-san was polite."), decide({ Kenji: "man" }, { Kenji: "japanese" }));
    const name = newName(k, "", " was polite.").split(" bowed. ")[0];
    expect(String(k.body("m2"))).toBe(name + " bowed. " + name + "-san was polite.");
  });

  test("a new name is never one the reader's own word swaps put in", async () => {
    // Every French name for a woman but the first is put in by a swap of the
    // reader's own, so the first is the only one left to give.
    const rest = POOL.french.f.slice(1);
    const swaps: any[] = [];
    for (let i = 0; i < rest.length; i += 40) swaps.push({ find: "Zqx" + i, put: rest.slice(i, i + 40).join("\n") });
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model", swapOn: true, swaps }, namesChat("Elara waved."), { jev: decide({ Elara: "woman" }, { Elara: "french" }) });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-own" });
    await wait(80);
    expect(h.body("m2")).toBe(POOL.french.f[0] + " waved.");
  });

  test("a place of more than one word is not given when any of its words is already in the story", async () => {
    // The card holds every word of every Spanish place but one, so that one
    // is the only place left to give.
    const places = POOL.spanish.places;
    const word = (w: string) => w.toLowerCase();
    const last = places.find((p) => p.indexOf(" ") < 0 && places.filter((q) => q !== p).every((q) => q.split(" ").every((w) => word(w) !== word(p))));
    expect(last).toBeTruthy();
    const words = new Set<string>();
    for (const p of places) if (p !== last) for (const w of p.split(" ")) words.add(w);
    const card = Array.from(words).map((w) => w[0].toUpperCase() + w.slice(1)).join(". ");
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model" }, namesChat("They rode for Oakhaven."), { jev: decide({ Oakhaven: "place" }, { Oakhaven: "spanish" }), cards: { ch1: { ...CARD, description: card } } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-place" });
    await wait(80);
    expect(h.body("m2")).toBe("They rode for " + last + ".");
  });

  test("two names written family name first keep that order", async () => {
    const h = await run(namesChat("Ogawa Kenji bowed low."), decide({ "Ogawa Kenji": "man" }, { "Ogawa Kenji": "japanese" }));
    const [fam, first] = newName(h, "", " bowed low.").split(" ");
    expect(POOL.japanese.ff.concat(POOL.japanese.fm)).toContain(fam);
    expect(POOL.japanese.m).toContain(first);
  });

  test("a Decision model that cannot be asked changes no name, and says why once", async () => {
    const limit = () => ({ status: 429, body: '{"error":"Rate limit exceeded: too many requests per minute"}' });
    const h = await run(namesChat("Elara waved."), limit);
    expect(h.body("m2")).toBe("Elara waved.");
    const told = h.sent.filter((x: any) => x.type === "swap_trouble");
    expect(told.length).toBe(1);
    expect(told[0].why.startsWith("Fresh names could not ask the Decision model, so no new name was given:")).toBe(true);
  });

  test("your own message gets no fresh names", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The ferry bell rang." },
      { id: "m2", role: "user", content: "Elara waves at me" },
    ];
    const h = await armed([], { refineOn: false, namesOn: true, namesBy: "model", mineOn: true }, msgs, { jev: decide({ Elara: "woman" }, { Elara: "french" }) });
    await h.front({ type: "swap_now", requestId: "s1", chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe("Elara waves at me");
    expect(h.jevCalls.length).toBe(0);
  });

  test("Ask before swapping holds a new name only while word swaps are on", async () => {
    const off = await run(namesChat("Elara waved."), decide({ Elara: "woman" }, { Elara: "french" }), { swapAsk: true });
    expect(off.body("m2")).not.toBe("Elara waved.");
    const on = await run(namesChat("Elara waved."), decide({ Elara: "woman" }, { Elara: "french" }), { swapAsk: true, swapOn: true, swaps: [{ find: "lantern", put: "lamp", same: true }] });
    expect(on.body("m2")).toBe("Elara waved.");
    expect(on.sent.some((x: any) => x.type === "confirm_refine")).toBe(true);
  });

  // Free asks no model. Hybrid, the default, asks only what the code could
  // not tell from the stock list and the story.
  describe("Free and Hybrid", () => {
    // Names held by one tradition only, so a card full of them points at it.
    const held = new Map<string, Set<string>>();
    for (const k of Object.keys(POOL)) for (const l of Object.values(POOL[k])) for (const x of l) held.set(x.toLowerCase(), (held.get(x.toLowerCase()) || new Set()).add(k));
    const only = (t: string, list: string) => POOL[t][list].filter((n) => n.indexOf(" ") < 0 && held.get(n.toLowerCase())!.size === 1);
    const setIn = (t: string) => {
      const [a, b, c, d] = only(t, "f").slice(0, 2).concat(only(t, "m").slice(0, 2));
      return "The inn belongs to " + a + ", and " + b + " and " + c + " work there with " + d + ".";
    };
    const go = async (reply: string, over: any, jev: any, opts: any = {}) => {
      const h = await armed([], { refineOn: false, namesOn: true, ...over }, namesChat(reply), { jev: jev, ...opts });
      await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
      await wait(80);
      return h;
    };
    const noCall = () => {
      throw new Error("no Decision call was expected");
    };

    test("the built-in list gives a kind for every name", () => {
      const at = SRC.indexOf("const NAMES_LIST = [");
      const lines = SRC.slice(at, SRC.indexOf("].join(", at)).match(/'[^']+'/g) || [];
      expect(lines.length).toBe(325);
      expect(new Set(lines.map((l) => l.replace(/ \(.*/, "").toLowerCase())).size).toBe(325);
      for (const l of lines) expect(l).toMatch(/ \((woman|man|person|family|place)\)'$/);
    });

    test("the names added in 1.91.0 are changed, with no model asked", async () => {
      const at = SRC.indexOf("const NAMES_LIST = [");
      const added = (SRC.slice(at, SRC.indexOf("].join(", at)).match(/'[^']+'/g) || []).map((l) => l.replace(/^'| \(.*/g, "")).slice(302);
      expect(added.length).toBe(23);
      for (const name of added) {
        const h = await go("They asked for " + name + " at the dock.", { namesBy: "free" }, noCall, { cards: { ch1: { ...CARD, description: setIn("japanese") } } });
        expect([name, newName(h, "They asked for ", " at the dock.") !== name]).toEqual([name, true]);
      }
    });

    test("a stock name that is also a plain word is in doubt while it only starts sentences", async () => {
      const cards = { cards: { ch1: { ...CARD, description: setIn("japanese") } } };
      for (const plain of ["Hemlock grew by the wall.", "The rain stopped. Solace came slowly.", 'She read, "Thorn and bramble grew there."']) {
        expect((await go(plain, { namesBy: "free" }, noCall, cards)).body("m2")).toBe(plain);
        const asked = await go(plain, {}, decide({ Hemlock: "other", Solace: "other", Thorn: "other" }, {}), cards);
        expect(Object.keys(asked.jevCalls[0].body.questions)).toEqual(["what_0"]);
        expect(asked.body("m2")).toBe(plain);
      }
      const named = await go("Hemlock sat down. Nobody had seen Hemlock in a week.", { namesBy: "free" }, noCall, cards);
      expect(named.body("m2")).not.toContain("Hemlock");
      const pair = await go("Kael Thorn waved from the dock.", { namesBy: "free" }, noCall, cards);
      expect(pair.body("m2")).not.toMatch(/Kael|Thorn/);
    });

    test("Hybrid is the default, and with a story that shows its tradition, no model is asked", async () => {
      const h = await go("A woman named Elara waved from the dock.", {}, noCall, { cards: { ch1: { ...CARD, description: setIn("japanese") } } });
      expect(h.jevCalls.length).toBe(0);
      const got = newName(h, "A woman named ", " waved from the dock.");
      expect(POOL.japanese.f).toContain(got);
      const said = h.sent.find((x: any) => x.type === "refined");
      expect(said.swapped).toEqual(['"Elara" for "' + got + '". Fresh names: the first name of a woman, new in this chat, from Japanese names, with no model call']);
    });

    test("Hybrid asks only about the tradition when the story does not show it", async () => {
      const h = await go("A woman named Elara waved from the dock.", {}, decide({}, { Elara: "finnish" }));
      expect(h.jevCalls.length).toBe(1);
      expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["from_0"]);
      expect(POOL.finnish.f).toContain(newName(h, "A woman named ", " waved from the dock."));
    });

    test("Hybrid asks what a name is when it may be part of a longer name", async () => {
      const h = await go("Nova Scotia was a long way off.", {}, decide({ Nova: "other" }, { Nova: "english" }), { cards: { ch1: { ...CARD, description: setIn("japanese") } } });
      expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["what_0"]);
      expect(h.body("m2")).toBe("Nova Scotia was a long way off.");
    });

    test("a title says whether a family name is a woman's, so its form needs no question", async () => {
      const h = await go("Lady Voss bowed.", {}, noCall, { cards: { ch1: { ...CARD, description: setIn("east_slavic") } } });
      expect(h.jevCalls.length).toBe(0);
      expect(POOL.east_slavic.ff).toContain(newName(h, "Lady ", " bowed."));
    });

    test("with no title, a family name in a tradition with two forms is asked about", async () => {
      const h = await go("Voss bowed.", {}, decide({ Voss: "woman_family" }, {}), { cards: { ch1: { ...CARD, description: setIn("east_slavic") } } });
      expect(Object.keys(h.jevCalls[0].body.questions)).toEqual(["what_0"]);
      expect(POOL.east_slavic.ff).toContain(newName(h, "", " bowed."));
    });

    test("Free asks no model, and with no names in the story takes the first tradition ticked", async () => {
      const h = await go("A woman named Elara waved from the dock.", { namesBy: "free", namesFrom: { english: false } }, noCall);
      expect(h.jevCalls.length).toBe(0);
      expect(POOL.irish.f).toContain(newName(h, "A woman named ", " waved from the dock."));
    });

    test("Free leaves a name whose kind the list does not give, and one that may be a word here", async () => {
      const h = await go("Quill saw a raven. Raven left.", { namesBy: "free", namesList: "Quill\nRaven (person)" }, noCall);
      expect(h.body("m2")).toBe("Quill saw a raven. Raven left.");
      expect(h.jevCalls.length).toBe(0);
    });

    test("when the call fails, Hybrid still gives the names it worked out alone", async () => {
      const limit = () => ({ status: 429, body: '{"error":"Rate limit exceeded"}' });
      const h = await go("Lady Voss met Nova Scotia's envoy.", {}, limit, { cards: { ch1: { ...CARD, description: setIn("east_slavic") } } });
      const body = String(h.body("m2"));
      expect(body.startsWith("Lady Voss")).toBe(false);
      expect(body.endsWith(" met Nova Scotia's envoy.")).toBe(true);
      const told = h.sent.filter((x: any) => x.type === "swap_trouble");
      expect(told[0].why.startsWith("Fresh names could not ask the Decision model, so the names it could not work out alone were left as they are:")).toBe(true);
    });
  });
});

// Swaps with nothing to put instead can take out the whole sentence, or the
// end of it, and can leave dialogue alone. A limit keeps them from taking out
// too much of a reply, and a reply is never emptied.
describe("swaps kept for habits, words from your last message, and the worn phrase list", () => {
  const run = async (messages: Msg[], swaps: any[], over: any = {}, opts: any = {}) => {
    const h = await armed([], { refineOn: false, swapOn: true, swapCutMax: 100, swaps, ...over }, messages, opts);
    await h.ended({ chatId: "c1", messageId: messages[messages.length - 1].id, generationId: "g-" + Math.random() });
    await wait(60);
    return h;
  };
  const quiet: Msg[] = [
    { id: "m0", role: "assistant", content: "The ferry came in late." },
    { id: "m1", role: "user", content: "i wait on the dock" },
  ];

  test("Only once it is a habit keeps the first use in a reply, and swaps the rest", async () => {
    const h = await run(quiet.concat([{ id: "m2", role: "assistant", content: "Bram waved. Bram left." }]), [
      { find: "Bram", put: "Ilse", same: true, habit: true },
    ]);
    expect(h.body("m2")).toBe("Bram waved. Ilse left.");
    const off = await run(quiet.concat([{ id: "m2", role: "assistant", content: "Bram waved. Bram left." }]), [
      { find: "Bram", put: "Ilse", same: true },
    ]);
    expect(off.body("m2")).toBe("Ilse waved. Ilse left.");
  });

  test("Only once it is a habit keeps the first sentence when the swap takes out sentences", async () => {
    const reply = "Her breath hitched at the rail. The ferry docked. Her breath hitched again.";
    const h = await run(quiet.concat([{ id: "m2", role: "assistant", content: reply }]), [
      { find: "breath hitched", put: "", same: true, cut: "sentence", habit: true },
    ]);
    expect(h.body("m2")).toBe("Her breath hitched at the rail. The ferry docked.");
  });

  test("Only once it is a habit swaps every use when one of the last 5 replies has it", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "Her breath hitched when the horn sounded." },
      { id: "m1", role: "user", content: "i wait on the dock" },
      { id: "m2", role: "assistant", content: "The ferry docked. Her breath hitched at the rail." },
    ];
    const h = await run(msgs, [{ find: "breath hitched", put: "", same: true, cut: "sentence", habit: true }]);
    expect(h.body("m2")).toBe("The ferry docked.");
  });

  test("Only once it is a habit looks back 5 replies and no further", async () => {
    const msgs: Msg[] = [{ id: "a0", role: "assistant", content: "Bram waved from the stern." }];
    for (let i = 1; i <= 5; i++)
      msgs.push({ id: "u" + i, role: "user", content: "go on" }, { id: "a" + i, role: "assistant", content: "The ferry rocked." });
    msgs.push({ id: "u6", role: "user", content: "go on" }, { id: "m9", role: "assistant", content: "Bram waved. Bram left." });
    const h = await run(msgs, [{ find: "Bram", put: "Ilse", same: true, habit: true }]);
    expect(h.body("m9")).toBe("Bram waved. Ilse left.");
  });

  test("a word from your last message is not swapped in the reply to it", async () => {
    const msgs = quiet.concat([{ id: "m2", role: "assistant", content: "The dock creaked under her." }]);
    const h = await run(msgs, [{ find: "dock", put: "pier", same: true }]);
    expect(h.body("m2")).toBe("The dock creaked under her.");
    const off = await run(msgs, [{ find: "dock", put: "pier", same: true }], { swapYours: false });
    expect(off.body("m2")).toBe("The pier creaked under her.");
  });

  test("only the words you wrote are left: the other words of the same swap still go", async () => {
    const msgs = quiet.concat([{ id: "m2", role: "assistant", content: "The dock creaked. The wharf was empty." }]);
    const h = await run(msgs, [{ find: "dock\nwharf", put: "pier", same: true }]);
    expect(h.body("m2")).toBe("The dock creaked. The pier was empty.");
  });

  test("the list of worn phrases names each one with how many replies have it", async () => {
    const msgs: Msg[] = [
      { id: "m0", role: "assistant", content: "The horn sounded and a chill crept down her spine." },
      { id: "m1", role: "user", content: "i wait" },
      { id: "m2", role: "assistant", content: "Rain came and a chill crept down her spine again." },
      { id: "m3", role: "user", content: "i keep waiting" },
      { id: "m4", role: "assistant", content: "The ferry left, and a chill crept down her spine." },
    ];
    const h = await armed([], { wornOn: true, wornLeast: 2 }, msgs);
    await h.front({ type: "list_worn", requestId: "w", chatId: "c1" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "worn_list" && m.requestId === "w");
    expect(got.why).toBe("");
    const row = got.list.find((r: any) => /chill crept down/.test(r.phrase));
    expect(row).toBeTruthy();
    expect(row.replies).toBe(3);
  });

  test("the list of worn phrases says why it is empty", async () => {
    const h = await armed([], { wornOn: true, wornLeast: 3 }, quiet.concat([{ id: "m2", role: "assistant", content: "The ferry left." }]));
    await h.front({ type: "list_worn", requestId: "w", chatId: "c1" });
    await wait(50);
    const got = h.sent.find((m: any) => m.type === "worn_list" && m.requestId === "w");
    expect(got.list).toEqual([]);
    expect(got.why).toBe("This chat has 2 replies. A phrase has to be in 3 replies to count.");
    await h.front({ type: "list_worn", requestId: "x" });
    await wait(20);
    expect(h.sent.find((m: any) => m.type === "worn_list" && m.requestId === "x").why).toMatch(/No chat is open/);
  });
});

describe("word swaps that take out a sentence or its end", () => {
  const chat = (reply: string): Msg[] => [
    { id: "m0", role: "assistant", content: "The tide is out, and the pier is empty." },
    { id: "m1", role: "user", content: "i follow the rope down" },
    { id: "m2", role: "assistant", content: reply },
  ];
  const run = async (reply: string, swaps: any[], over: any = {}) => {
    // No limit unless a test sets one, since these replies are short.
    const h = await armed([], { refineOn: false, swapOn: true, swapCutMax: 100, swaps, ...over }, chat(reply));
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(60);
    return h;
  };
  const whole = (find: string, more: any = {}) => [{ find, put: "", same: true, cut: "sentence", ...more }];
  const end = (find: string, more: any = {}) => [{ find, put: "", same: true, cut: "end", ...more }];

  test("a tag that only wraps the sentence, such as colored dialogue, does not stop an end or a sentence going", async () => {
    const reply = 'Tamsin let go of the rope. <font color="#9ad">"Hold the lantern, Odo, or I swear the tide will drown us both."</font> She waited.';
    const tail = await run(reply, end("drown us both"));
    expect(tail.body("m2")).toBe('Tamsin let go of the rope. <font color="#9ad">"Hold the lantern, Odo."</font> She waited.');
    // The whole sentence is dialogue, so its end goes instead.
    const all = await run(reply, whole("drown us both"));
    expect(all.body("m2")).toBe('Tamsin let go of the rope. <font color="#9ad">"Hold the lantern, Odo."</font> She waited.');
    // A sentence in its own tags goes with them, and no empty tags are left.
    const wrapped = await run("Tamsin let go of the rope. <i>Her pulse skipped a beat.</i> She waited.", whole("pulse skipped"));
    expect(wrapped.body("m2")).toBe("Tamsin let go of the rope. She waited.");
    // A tag that opens in front and closes after the next sentence stays.
    const open = await run("<i>Her pulse skipped a beat. She waited.</i>", whole("pulse skipped"));
    expect(open.body("m2")).toBe("<i>She waited.</i>");
    // A tag inside the sentence still keeps it whole.
    const inside = await run("Tamsin let go. Her <b>pulse</b> skipped a beat. She waited.", whole("skipped a beat"));
    expect(inside.body("m2")).toBe("Tamsin let go. Her <b>pulse</b> skipped a beat. She waited.");
  });

  const rest = (find: string, more: any = {}) => [{ find, put: "", same: true, cut: "rest", ...more }];
  test("from the words to the end takes the rest of the sentence and keeps its punctuation", async () => {
    const after = " Tamsin coiled the rope.";
    for (const [find, reply, want] of [
      // Dialogue: up to the closing quotation mark, whatever mark it is.
      [", like", '"So, you talk to the gulls now, like they ever answer anybody?"', '"So, you talk to the gulls now?"'],
      [", like", "\u201cYou keepin\u2019 the lamp, like you savin\u2019 it for somethin\u2019?\u201d", "\u201cYou keepin\u2019 the lamp?\u201d"],
      [", like", "\u2018You\u2019re keeping the lamp, like you\u2019re told?\u2019 Odo said.", "\u2018You\u2019re keeping the lamp?\u2019 Odo said."],
      [", like", "\u300cBoat, like raft?\u300d", "\u300cBoat?\u300d"],
      [", like", '"\'Cause the tide is in, like you got nothin\' to do?"', '"\'Cause the tide is in?"'],
      // The speech tag after it stays, with its comma.
      [", like", '"Take the lamp, like I asked," Odo said, turning away.', '"Take the lamp," Odo said, turning away.'],
      [", like", '"Take the lamp, like I asked. The tide is in."', '"Take the lamp. The tide is in."'],
      [", like", '"Take the lamp, like\u2014"', '"Take the lamp\u2014"'],
      [", like", '<font color="#9ad">"Boat, like raft?"</font>', '<font color="#9ad">"Boat?"</font>'],
      // Narration.
      [", like", "It was the wind, like a loose board on the pier.", "It was the wind."],
      [", like", '"Hold it," Odo said, like always.', '"Hold it," Odo said.'],
      ["like a loose", "It was the wind, like a loose board on the pier.", "It was the wind."],
      ["like", "It was the wind (like a loose board).", "It was the wind."],
      [", like", "*It was the wind, like a loose board.*", "*It was the wind.*"],
      [", like", "It was the wind, like a *loose* board.", "It was the wind."],
      [", like", "It was the wind, like a board that was *loose*.", "It was the wind."],
      [", like", "It was the wind, like a board, like a gull.", "It was the wind."],
      [", like", "It was the wind, like a loose board", "It was the wind"],
    ]) {
      const h = await run(reply + "\n\n" + after.trim(), rest(find));
      expect(h.body("m2")).toBe(want + "\n\n" + after.trim());
    }
  });

  test("from the words to the end leaves a sentence it would break", async () => {
    for (const [find, reply] of [
      // Nothing is left in front of the words.
      ["like you", '"Like you could stay." Tamsin waited.'],
      ["like you", 'Odo said, "like you could stay." Tamsin waited.'],
      // Dialogue, a tag, code, a bracket, markup or a quotation is cut in two.
      [", like", 'Tamsin nodded, like always, and said, "Hold it."'],
      [", like", "It was the wind, like a <b>loose</b> board."],
      [", like", "It was the wind, like `a board`."],
      [", like", "It was the wind (a gull, like before) and it stopped."],
      [", like", "It was *the wind, like a board* and it stopped."],
      [", like", "\"He said 'the wind, like a board' and left.\""],
      [", like", "\u2018Take the lamp, like \u2018now\u2019 or sooner.\u2019"],
      [", like", "It was a gull, likely."],
    ]) {
      const h = await run(reply, rest(find));
      expect(h.body("m2")).toBe(reply);
    }
  });

  test("from the words to the end follows Leave dialogue alone, the limit and Only once it is a habit", async () => {
    const said = '"Boat, like raft?" Tamsin asked. It was the wind, like a loose board.';
    expect((await run(said, rest(", like", { noTalk: true }))).body("m2")).toBe('"Boat, like raft?" Tamsin asked. It was the wind.');
    expect((await run(said, rest(", like"))).body("m2")).toBe('"Boat?" Tamsin asked. It was the wind.');
    expect((await run(said, rest(", like"), { swapCutMax: 10 })).body("m2")).toBe(said);
    expect((await run(said, rest(", like", { habit: true }))).body("m2")).toBe('"Boat, like raft?" Tamsin asked. It was the wind.');
    // Something to put instead turns the choice off, as with the others.
    expect((await run(said, [{ find: ", like", put: ", and", same: true, cut: "rest" }])).body("m2")).toBe('"Boat, and raft?" Tamsin asked. It was the wind, and a loose board.');
  });

  test("the other three choices of What to take out, on the same reply", async () => {
    const reply = "Tamsin coiled the rope, her pulse skipping. She looked at the water.";
    const words = await run(reply, [{ find: "her pulse skipping", put: "", same: true, cut: "words" }]);
    expect(words.body("m2")).toBe("Tamsin coiled the rope. She looked at the water.");
    const tail = await run(reply, end("pulse skipping"));
    expect(tail.body("m2")).toBe("Tamsin coiled the rope. She looked at the water.");
    const all = await run(reply, whole("pulse skipping"));
    expect(all.body("m2")).toBe("She looked at the water.");
    // Only the words leaves the rest of the end; the end takes it back to the comma.
    const short = await run(reply, [{ find: "skipping", put: "", same: true, cut: "words" }]);
    expect(short.body("m2")).toBe("Tamsin coiled the rope, her pulse. She looked at the water.");
    const shortEnd = await run(reply, end("skipping"));
    expect(shortEnd.body("m2")).toBe("Tamsin coiled the rope. She looked at the water.");
    // With something to put instead, the words are swapped, whatever was picked.
    const put = await run(reply, [{ find: "skipping", put: "racing", same: true, cut: "sentence" }]);
    expect(put.body("m2")).toBe("Tamsin coiled the rope, her pulse racing. She looked at the water.");
  });

  test("the whole sentence goes, with the space before it", async () => {
    const h = await run("Tamsin coiled the rope. Her pulse skipped a beat. She looked at the water.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Tamsin coiled the rope. She looked at the water.");
  });

  test("a speech tag belongs to its quote, so a whole-sentence cut leaves it", async () => {
    const reply = '"Is the rope dry?" asked Tamsin. She coiled it.';
    const h = await run(reply, whole("asked Tamsin"));
    expect(h.body("m2")).toBe(reply);
  });

  test("an end that starts at and takes the comma in front of it", async () => {
    const h = await run("Tamsin tied off the rope, and her pulse skipped. She looked at the water.", end("pulse skipped"));
    expect(h.body("m2")).toBe("Tamsin tied off the rope. She looked at the water.");
  });

  test("a sentence at the start of a line takes the space after it", async () => {
    const h = await run("Her pulse skipped a beat. Tamsin coiled the rope.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Tamsin coiled the rope.");
  });

  test("a sentence that was a whole paragraph takes its line, and no third blank line is left", async () => {
    const h = await run("Tamsin coiled the rope.\n\nHer pulse skipped a beat.\n\nShe looked at the water.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Tamsin coiled the rope.\n\nShe looked at the water.");
  });

  test("markup around the sentence goes with it, and markup around a longer action stays", async () => {
    let h = await run("*Her pulse skipped a beat.* Tamsin coiled the rope.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Tamsin coiled the rope.");
    h = await run("*Tamsin coiled the rope. Her pulse skipped a beat.*", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("*Tamsin coiled the rope.*");
    h = await run("*Her pulse skipped a beat. Tamsin coiled the rope.*", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("*Tamsin coiled the rope.*");
  });

  // Words taken out where a sentence starts behind an opening mark: the
  // comma after them goes, and the next word gets a capital.
  test("words taken out after an opening mark leave the sentence start clean", async () => {
    const gone = [{ find: "suddenly", put: "", same: true }];
    let h = await run("*Suddenly, the hatch swung open.*", gone);
    expect(h.body("m2")).toBe("*The hatch swung open.*");
    h = await run('"Honestly, we row now," Juno said.', [{ find: "honestly", put: "", same: true }]);
    expect(h.body("m2")).toBe('"We row now," Juno said.');
    h = await run("\u201cHonestly, we row now,\u201d Juno said.", [{ find: "honestly", put: "", same: true }]);
    expect(h.body("m2")).toBe("\u201cWe row now,\u201d Juno said.");
    h = await run("- Suddenly, Pell left the pier.", gone);
    expect(h.body("m2")).toBe("- Pell left the pier.");
    h = await run("Juno waited. *Suddenly, the hatch swung open.*", gone);
    expect(h.body("m2")).toBe("Juno waited. *The hatch swung open.*");
  });

  test("an end inside its own markup takes the markup with it", async () => {
    let h = await run("Juno waited by the rail, **her pulse racing**.", end("pulse racing"));
    expect(h.body("m2")).toBe("Juno waited by the rail.");
    // The markup closes after the period, so the period is kept.
    h = await run("Juno waited by the rail, *her pulse racing.* Pell turned.", end("pulse racing"));
    expect(h.body("m2")).toBe("Juno waited by the rail. Pell turned.");
    // Words alone in their own markup take it with them.
    h = await run("Juno waited, **her pulse racing**, by the rail.", [{ find: "her pulse racing", put: "", same: true }]);
    expect(h.body("m2")).toBe("Juno waited, by the rail.");
  });

  test("a sentence with curly single quotes counts as dialogue", async () => {
    const reply = "Juno coiled the line. \u2018Her pulse skipped,\u2019 Pell read aloud.";
    const h = await run(reply, whole("pulse skipped"));
    expect(h.body("m2")).toBe(reply);
  });

  test("the number of a numbered line is not a sentence of its own", async () => {
    const h = await run("1. Juno lit the lamp.\n2. Her pulse quickened.\n3. The wick took.", whole("pulse quickened"));
    expect(h.body("m2")).toBe("1. Juno lit the lamp.\n3. The wick took.");
  });

  test("a find in a script written without spaces is matched", async () => {
    const h = await run("\u5f7c\u306f\u5fae\u7b11\u3093\u3060\u3002", [{ find: "\u5fae\u7b11\u3093\u3060", put: "\u7b11\u3063\u305f", same: true }]);
    expect(h.body("m2")).toBe("\u5f7c\u306f\u7b11\u3063\u305f\u3002");
  });

  test("an end rule that can only take the words does not count against the limit", async () => {
    const h = await run("Juno stood, knuckles white, and let go of the line.", end("knuckles white"), { swapCutMax: 1 });
    expect(h.body("m2")).toBe("Juno stood, and let go of the line.");
  });

  test("text that matches one of your patterns to hide is not swapped", async () => {
    const swaps = [{ find: "tired", put: "spent", same: true }];
    const h = await run("[Stamina: tired] Juno was tired of the rope.", swaps, { protectOn: true, shieldAdd: "\\[Stamina: [^\\]]*\\]" });
    expect(h.body("m2")).toBe("[Stamina: tired] Juno was spent of the rope.");
  });

  test("a no-break space between sentences is taken with the sentence", async () => {
    const h = await run("Juno coiled the rope.\u00a0Her pulse skipped a beat.\u00a0She looked at the water.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Juno coiled the rope.\u00a0She looked at the water.");
  });

  test("a sentence with dialogue in it is never taken whole: its end goes, or it stays", async () => {
    let h = await run('"Hold it," Tamsin said, in a voice like gravel.', whole("in a voice like gravel"));
    expect(h.body("m2")).toBe('"Hold it," Tamsin said.');
    h = await run('In a voice like gravel she said "hold it."', whole("in a voice like gravel"));
    expect(h.body("m2")).toBe('In a voice like gravel she said "hold it."');
  });

  test("the end of the sentence goes from the comma, the dash or the and before it", async () => {
    let h = await run("Tamsin leaned on the post, knuckles white.", end("knuckles white"));
    expect(h.body("m2")).toBe("Tamsin leaned on the post.");
    h = await run("Tamsin leaned on the post, her knuckles white.", end("knuckles white"));
    expect(h.body("m2")).toBe("Tamsin leaned on the post.");
    h = await run("Tamsin leaned on the post \u2014 knuckles white.", end("knuckles white"));
    expect(h.body("m2")).toBe("Tamsin leaned on the post.");
    h = await run("Tamsin leaned on the post and her knuckles went white.", end("knuckles went white"));
    expect(h.body("m2")).toBe("Tamsin leaned on the post.");
  });

  test("the end can start at an as or a while that starts a clause", async () => {
    let h = await run("Tamsin waited at the gate as her pulse raced.", end("pulse raced"));
    expect(h.body("m2")).toBe("Tamsin waited at the gate.");
    h = await run("Tamsin waited at the gate while her pulse raced.", end("pulse raced"));
    expect(h.body("m2")).toBe("Tamsin waited at the gate.");
    h = await run("Tamsin waited at the gate as the rain fell.", end("the rain fell"));
    expect(h.body("m2")).toBe("Tamsin waited at the gate.");
  });

  test("an as that compares, and a while that is a stretch of time, do not start an end", async () => {
    let h = await run("Tamsin held on as long as her pulse raced.", end("pulse raced"));
    expect(h.body("m2")).toBe("Tamsin held on as long as her.");
    h = await run("Tamsin held on for a while her pulse raced.", end("pulse raced"));
    expect(h.body("m2")).toBe("Tamsin held on for a while her.");
    h = await run("Tamsin worked as long hours as anyone, as her pulse raced.", end("pulse raced"));
    expect(h.body("m2")).toBe("Tamsin worked as long hours as anyone.");
  });

  test("words that do not end the sentence are taken out alone", async () => {
    const h = await run("Tamsin stood, knuckles white, and let go.", end("knuckles white"));
    expect(h.body("m2")).toBe("Tamsin stood, and let go.");
  });

  test("Leave dialogue alone keeps the words inside quotation marks", async () => {
    const swaps = [{ find: "in a voice like gravel", put: "", same: true, noTalk: true }];
    const h = await run('"Say it in a voice like gravel," Tamsin said. Odo answered in a voice like gravel.', swaps);
    expect(h.body("m2")).toBe('"Say it in a voice like gravel," Tamsin said. Odo answered.');
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual(['"in a voice like gravel" for nothing']);
  });

  test("Leave dialogue alone works for a swap that puts something in, too", async () => {
    const swaps = [{ find: "Odo", put: "Fenwick", same: true, noTalk: true }];
    const h = await run('Odo waved. “Odo is late,” she said.', swaps);
    expect(h.body("m2")).toBe('Fenwick waved. “Odo is late,” she said.');
  });

  test("Match capitals finds only the capitals typed, and puts the choice in as typed", async () => {
    const reply = "Reed tied the skiff. The reed bent. REED shouted back.";
    const loose = await run(reply, [{ find: "Reed", put: "Corwin", same: true }]);
    expect(loose.body("m2")).toBe("Corwin tied the skiff. The Corwin bent. CORWIN shouted back.");
    const exact = await run(reply, [{ find: "Reed", put: "Corwin", same: true, exactCase: true }]);
    expect(exact.body("m2")).toBe("Corwin tied the skiff. The reed bent. REED shouted back.");
    const typed = await run("The tide turned.", [{ find: "tide", put: "Ebb", same: true, exactCase: true }]);
    expect(typed.body("m2")).toBe("The Ebb turned.");
  });

  test("Match capitals works for a swap that takes out a sentence", async () => {
    const reply = "Wren waited. A Shiver ran through her. A shiver ran through the rope.";
    const h = await run(reply, [{ find: "Shiver", put: "", same: true, cut: "sentence", exactCase: true }]);
    expect(h.body("m2")).toBe("Wren waited. A shiver ran through the rope.");
  });

  test("past the limit, a cut is left as it was, and the Log says why", async () => {
    const reply = "Tamsin coiled the rope. Her pulse skipped a beat and her whole chest felt tight as the tide went out.";
    let h = await run(reply, whole("pulse skipped a beat"), { swapCutMax: undefined });
    expect(h.body("m2")).toBe(reply);
    h = await run(reply, whole("pulse skipped a beat").concat([{ find: "coiled", put: "wound", same: true }]), { swapCutMax: 30 });
    expect(h.body("m2")).toBe("Tamsin wound the rope. Her pulse skipped a beat and her whole chest felt tight as the tide went out.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped.join("; ")).toContain("1 word swap was left as it was, so that no more than 30% of the reply is taken out");
    h = await run(reply, whole("pulse skipped a beat"), { swapCutMax: 80 });
    expect(h.body("m2")).toBe("Tamsin coiled the rope.");
  });

  test("a reply is never emptied, even with no limit", async () => {
    const reply = "Her pulse skipped a beat.";
    const h = await run(reply, whole("pulse skipped a beat"), { swapCutMax: 100 });
    expect(h.body("m2")).toBe(reply);
  });

  test("a swap with something to put instead swaps the words, whatever its cut says", async () => {
    const h = await run("Her pulse skipped a beat. Tamsin coiled the rope.", [{ find: "skipped a beat", put: "jumped", same: true, cut: "sentence" }]);
    expect(h.body("m2")).toBe("Her pulse jumped. Tamsin coiled the rope.");
  });

  // The example in docs/swaps.md, run as written, with the limit at 30.
  test("the example on the docs page", async () => {
    const reply =
      "Rook set the kettle on the stove and waited for the water to boil. Her pulse skipped a beat. He turned to the window, jaw tight. \"Keep your jaw tight out there,\" he said.";
    const swaps = [
      { find: "pulse skipped a beat", put: "", same: true, cut: "sentence" },
      { find: "jaw tight", put: "", same: true, cut: "end", noTalk: true },
    ];
    const h = await run(reply, swaps, { swapCutMax: 30 });
    expect(h.body("m2")).toBe("Rook set the kettle on the stove and waited for the water to boil. He turned to the window. \"Keep your jaw tight out there,\" he said.");
    // Without Leave dialogue alone, the words in the dialogue go too.
    const loose = await run(reply, [swaps[0], { ...swaps[1], noTalk: false }], { swapCutMax: 30 });
    expect(loose.body("m2")).toBe("Rook set the kettle on the stove and waited for the water to boil. He turned to the window. \"Keep your out there,\" he said.");
  });

  test("a protected part is never inside a cut", async () => {
    const h = await run("Tamsin coiled the rope. Her pulse skipped a beat at `knot-9`.", whole("pulse skipped a beat"));
    expect(h.body("m2")).toBe("Tamsin coiled the rope. Her pulse skipped a beat at `knot-9`.");
  });
});

// The example in docs/swaps.md, run through the real code.
test("the word swaps example in the docs comes out as the docs say", async () => {
  const swaps = [
    { find: "Elara\nLyra", put: "Brindle\nMaeve\nTolly", same: true },
    { find: "barely above a whisper", put: "", same: true },
    { find: "jolt", put: "shiver", same: true },
  ];
  const reply = 'Elara leaned closer. "Lyra is gone," she said, barely above a whisper. A jolt ran through the room.';
  const h = await armed([], { refineOn: false, swapOn: true, swaps }, [
    { id: "m0", role: "assistant", content: "The gate stands open." },
    { id: "m1", role: "user", content: "i wait" },
    { id: "m2", role: "assistant", content: reply },
  ]);
  await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-doc1" });
  await wait(60);
  const m = /^(\w+) leaned closer\. "(\w+) is gone," she said\. A shiver ran through the room\.$/.exec(String(h.body("m2")));
  expect(m).not.toBeNull();
  expect(["Brindle", "Maeve", "Tolly"]).toContain(m![1]);
  expect(["Brindle", "Maeve", "Tolly"]).toContain(m![2]);
  expect(m![1]).not.toBe(m![2]);
  h.edit("m2", "Lyra laughed. Elara did not.");
  await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-doc2" });
  await wait(60);
  expect(h.body("m2")).toBe(m![2] + " laughed. " + m![1] + " did not.");
});

// An account copy that could not be read is never written over, so what is in
// it is not lost. The next use reads it again.
describe("an account copy that could not be read", () => {
  const old = { text: "Older words.", at: 1, chatId: "c1", messageId: "m9", after: "Newer words." };

  test("the replies you can put back are not written over, and are read again next time", async () => {
    // Failing for every read until the first refine is saved, then working.
    const fails: Record<string, number> = { "putback.json": 99 };
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>", "<REFINED>She stepped through. The cold hit her.</REFINED>"],
      { keepOriginal: true, keepPutBack: true, refineAgain: true },
      chat(),
      { perUser: { "u1:putback.json": [old] }, failReads: fails },
    );
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" });
    await wait(80);
    fails["putback.json"] = 0;
    expect(h.perUser["u1:putback.json"].map((k: any) => k.messageId)).toEqual(["m9"]);
    expect(h.notes.some((n) => n.kind === "warning" && /could not be read from your account/.test(n.text))).toBe(true);
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.perUser["u1:putback.json"].map((k: any) => k.messageId).sort()).toEqual(["m2", "m9"]);
  });

  test("a list that cannot be read is said once, in plain words before Lumiverse's own", async () => {
    const h = await armed([], { keepOriginal: true, keepPutBack: true }, chat(), {
      perUser: { "u1:putback.json": [old] },
      failReads: { "putback.json": 3 },
    });
    await h.front({ type: "list_undoable", requestId: "l1" });
    await h.front({ type: "list_undoable", requestId: "l2" });
    await h.front({ type: "list_undoable", requestId: "l3" });
    const said = h.notes.filter((n) => /put back could not be read/.test(n.text));
    expect(said.length).toBe(1);
    expect(said[0].text).toMatch(/^The replies you can put back could not be read from your account\. .*Lumiverse said: storage is busy$/);
    expect(said[0].text).not.toContain("nothing was saved over them");
  });

  test("a reply whose account settings cannot be read tells the panel why it was left alone", async () => {
    const h = host(chat(), ["She stepped through and the cold hit her."], { failReads: { "settings.json": 1 } });
    h.fire("GENERATION_ENDED", { chatId: "c1", messageId: "m2", generationId: "g-unread" }, "b");
    await wait(60);
    expect(h.asked.length).toBe(0);
    const stood = h.sent.filter((m: any) => m.type === "refine_stood_down");
    expect(stood.length).toBe(1);
    expect(String(stood[0].why)).toMatch(/^your settings could not be read from your account, so it was not refined\. The reason given: .*storage is busy$/);
  });

  test("a dismiss whose write failed is not answered, so the panel sends it again", async () => {
    const h = await armed(["She stepped through and the cold hit her."], { keepPutBack: true });
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(80);
    h.breakAccount();
    await h.front({ type: "forget_undo", items: [{ chatId: "c1", messageId: "m2" }], saveId: "f1" });
    await wait(40);
    expect(h.sent.filter((m: any) => m.type === "forget_done").length).toBe(0);
  });

  test("a failed account save names the save it was for", async () => {
    const h = await armed([], {});
    h.breakAccount();
    await h.front({ type: "save_presets", presets: [{ name: "Low tide", at: 1, settings: {} }], saveId: "p1" });
    const failed = h.sent.filter((m: any) => m.type === "account_save_failed").pop();
    expect(failed && failed.what).toBe("presets");
    expect(failed && failed.saveId).toBe("p1");
    // With the reason Lumiverse gave, so the panel can say it.
    expect(failed && failed.why).toContain("the disk is full");
  });

  test("settings that could not be read are answered as failed, not as nothing saved", async () => {
    const h = await armed([], {}, chat(), { failReads: { "settings.json": 1 } });
    await h.front({ type: "load_settings", requestId: "s1" });
    const failed = h.sent.filter((m) => m.type === "loaded_settings").pop();
    expect(failed.failed).toBe(true);
    expect(failed.settings).toBeNull();
    expect(String(failed.why)).toContain("storage is busy");
    await h.front({ type: "load_settings", requestId: "s2" });
    const after = h.sent.filter((m) => m.type === "loaded_settings").pop();
    expect(after.failed).toBe(false);
  });

  test("the names your word swaps picked are not written over", async () => {
    const swaps = [{ find: "Elara\nLyra", put: "Brindle\nMaeve\nTolly", same: true }];
    const h = await armed([], { refineOn: false, swapOn: true, swaps }, [
      { id: "m0", role: "assistant", content: "The gate stands open." },
      { id: "m1", role: "user", content: "i wait" },
      { id: "m2", role: "assistant", content: "Elara waved at Lyra." },
    ], { perUser: { "u1:swap-picks.json": { v: 1, chats: { c1: { at: 1, picks: { elara: "Maeve" } } } } }, failReads: { "swap-picks.json": 1 } });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-pf1" });
    await wait(60);
    // A pick made while the read failed is not written: the file is as it was.
    expect(h.perUser["u1:swap-picks.json"].chats.c1.picks).toEqual({ elara: "Maeve" });
    h.edit("m2", "Elara laughed.");
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-pf2" });
    await wait(60);
    expect(h.body("m2")).toBe("Maeve laughed.");
  });
});

// An instruction typed in the panel for one refine started by hand. It reaches
// the model only through {{instruction}}, in a block that is left out when
// nothing was typed.
describe("an instruction for one refine", () => {
  const said = (h: any, at = 0) => (h.asked[at].messages || []).map((m: any) => m.content).join("\n\n");
  const answer = ["<REFINED>She stepped through. The cold found her at once.</REFINED>"];

  test("the built-in prompt sends it in its own block, under the passage", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "  make it colder  " });
    await wait(80);
    const text = said(h);
    expect(text).toContain("<this_time>");
    expect(text).toContain("\nmake it colder\n</this_time>");
    expect(text.indexOf("<passage>")).toBeLessThan(text.indexOf("<this_time>"));
    expect(text.indexOf("<this_time>")).toBeLessThan(text.indexOf("<hand_it_in>"));
    const told = h.sent.find((m: any) => m.type === "instruction_sent");
    expect(told && told.chars).toBe("make it colder".length);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r");
    expect(done.ok).toBe(true);
  });

  test("with a role picked, it goes as a message of its own, at the place picked, and the block is left out", async () => {
    for (const [place, at] of [["end", "last"], ["before_last", "second to last"], ["start", "first"]] as const) {
      const h = await armed(answer, { blocks: DEFAULT_BLOCKS, instructionRole: "system", instructionPlace: place });
      await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "keep the ferry bell in it" });
      await wait(80);
      const msgs = h.asked[0].messages as any[];
      const i = msgs.findIndex((m) => m.content === "keep the ferry bell in it");
      const want = at === "last" ? msgs.length - 1 : at === "first" ? 0 : msgs.length - 2;
      expect([place, i, msgs[i] && msgs[i].role]).toEqual([place, want, "system"]);
      expect(said(h)).not.toContain("<this_time>");
    }
  });

  test("as a message of its own, a prompt with no {{instruction}} block still sends it", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS.filter((b: any) => !/\{\{instruction\}\}/.test(b.text)), instructionRole: "user" });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "keep the ferry bell in it" });
    await wait(80);
    const msgs = h.asked[0].messages as any[];
    expect(msgs[msgs.length - 1]).toEqual({ role: "user", content: "keep the ferry bell in it" });
    expect(h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r").ok).toBe(true);
  });

  test("with nothing typed, the block is left out, words and all", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "   " });
    await wait(80);
    expect(said(h)).not.toContain("<this_time>");
    expect(said(h)).not.toContain("only on this pass");
    expect(h.sent.some((m: any) => m.type === "instruction_sent")).toBe(false);
  });

  test("the automatic pass never sends one", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(said(h)).not.toContain("<this_time>");
  });

  test("a refine of a selection sends it too", async () => {
    const h = await armed(["<REFINED>the cold found her</REFINED>"], { blocks: DEFAULT_BLOCKS });
    await h.front({
      type: "refine_selection",
      requestId: "s",
      chatId: "c1",
      messageId: "m2",
      picked: "the cold just hit her",
      ahead: "She stepped through and, suddenly, ",
      instruction: "fewer words",
    });
    await wait(80);
    expect(said(h)).toContain("\nfewer words\n</this_time>");
  });

  test("a prompt with no block for it refuses the refine before anything is sent", async () => {
    const h = await armed(answer);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "shorter" });
    await wait(80);
    expect(h.asked.length).toBe(0);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r");
    expect(done.ok).toBe(false);
    expect(done.why).toContain("{{instruction}}");
    expect(h.body("m2")).toBe("She stepped through and, suddenly, the cold just hit her.");
  });

  test("a reply that holds its refine is refined again when an instruction comes with it", async () => {
    const h = await armed(
      ["<REFINED>She stepped through and the cold hit her.</REFINED>", "<REFINED>She stepped through. Cold.</REFINED>"],
      { blocks: DEFAULT_BLOCKS },
    );
    await h.front({ type: "refine_now", requestId: "r1", chatId: "c1", messageId: "m2" });
    await wait(80);
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.asked.length).toBe(1);
    await h.front({ type: "refine_now", requestId: "r3", chatId: "c1", messageId: "m2", instruction: "shorter" });
    await wait(80);
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toBe("She stepped through. Cold.");
  });

  test("a refine held for a yes says so, so the panel can empty the box", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS, confirmBeforeSave: true });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "colder" });
    await wait(80);
    const done = h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r");
    expect(done.waiting).toBe(true);
  });

  test("the draft in the input box takes one too", async () => {
    const mine = [
      { id: "turn", name: "Passage", on: true, role: "user", text: "<passage>\n{{message}}\n</passage>" },
      { id: "instruction", name: "This Time", on: true, role: "user", text: "<this_time>\n{{instruction}}\n</this_time>" },
    ];
    const h = await armed(["<REFINED>I wait by the gate.</REFINED>"], { userBlocks: mine });
    await h.front({ type: "try_refine", requestId: "t", text: "i wait by teh gate", instruction: "first person, past tense" });
    await wait(80);
    expect(said(h)).toContain("<this_time>\nfirst person, past tense\n</this_time>");
    expect(h.sent.find((m: any) => m.type === "try_result").ok).toBe(true);
  });

  test("a long instruction is sent whole, with no character limit", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2", instruction: "x".repeat(5000) });
    await wait(80);
    const body = /<this_time>[\s\S]*?\n\n(x+)\n<\/this_time>/.exec(said(h));
    expect(body && body[1].length).toBe(5000);
  });


  // The example in docs/prompt.md, under An instruction for one refine.
  test("the example in the docs", async () => {
    const h = await armed(["<REFINED>Ives held her gaze for a long time. \"Go well, and come back.\"</REFINED>"], { blocks: DEFAULT_BLOCKS }, [
      { id: "m0", role: "assistant", content: "The dock was empty but for the two of them." },
      { id: "m1", role: "user", content: "i say goodbye" },
      { id: "m2", role: "assistant", content: "Ives held her gaze for a long time. \"Go well,\" he said at last. \"And come back.\"" },
    ]);
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", instruction: "make his goodbye one line" });
    await wait(80);
    expect(said(h)).toMatch(/<this_time>[\s\S]*\n\nmake his goodbye one line\n<\/this_time>/);
    expect(h.sent.find((m: any) => m.type === "instruction_sent").chars).toBe(25);
    expect(h.sent.find((m: any) => m.type === "refine_result" && m.requestId === "r").ok).toBe(true);
    await h.front({ type: "refine_now", requestId: "r2", chatId: "c1", messageId: "m1", mine: true });
    await wait(80);
    expect(said(h, 1)).not.toContain("<this_time>");
  });

  test("See what gets sent shows it", async () => {
    const h = await armed(answer, { blocks: DEFAULT_BLOCKS });
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2", instruction: "colder" });
    await wait(80);
    const got = h.sent.find((m: any) => m.type === "prompt_preview" && m.requestId === "p");
    expect(JSON.stringify(got)).toContain("colder\\n</this_time>");
  });
});

// Stop is a request for nothing more to happen to the message. A refine
// stopped partway leaves the reply as it came in, with no word swaps made and
// no Cut filler call, whichever way the refine was started.
describe("Stop with Cut filler on", () => {
  const REPLY = "Tamsin closed the shutters against the rain. Her breath caught. The lamp flickered on the sill.";
  const msgs = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The inn is half empty tonight." },
    { id: "m1", role: "user", content: "i sit by the window" },
    { id: "m2", role: "assistant", content: REPLY },
    { id: "m3", role: "user", content: "i wait" },
    { id: "m4", role: "assistant", content: "Tamsin waited. Her pulse quickened. The rain went on." },
  ];
  const cuts = (_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const answers: Record<string, any> = {};
    for (const id of Object.keys(body.questions)) answers[id] = { type: "noul", noul: 0.97 };
    return { status: 200, body: JSON.stringify({ answers }) };
  };
  const stopping = (h: () => any) => ({
    jev: cuts,
    whileAsking: () => {
      h().front({ type: "cancel_refine", requestId: "s" });
    },
  });
  const settings = { fillerOn: true, fillerCutMax: 100, swapOn: true, swaps: [{ find: "rain", put: "drizzle", same: true }] };

  test("the automatic pass", async () => {
    let h: any = null;
    h = await armed(["<REFINED>Tamsin shut the shutters on the rain.</REFINED>"], settings, msgs(), stopping(() => h));
    await h.ended({ chatId: "c1", messageId: "m4", generationId: "g1" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(h.jevCalls.length).toBe(0);
    expect(h.writes.length).toBe(0);
  });

  test("a refine by hand", async () => {
    let h: any = null;
    h = await armed(["<REFINED>Tamsin shut the shutters on the rain.</REFINED>"], settings, msgs(), stopping(() => h));
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(120);
    expect(h.asked.length).toBe(1);
    expect(h.jevCalls.length).toBe(0);
    expect(h.writes.length).toBe(0);
    expect(h.body("m2")).toBe(REPLY);
  });

  test("a run through the whole chat", async () => {
    let h: any = null;
    h = await armed(["<REFINED>Tamsin shut the shutters on the rain.</REFINED>", "<REFINED>x</REFINED>"], settings, msgs(), stopping(() => h));
    await h.front({ type: "refine_all", requestId: "w", chatId: "c1" });
    await wait(200);
    expect(h.asked.length).toBe(1);
    expect(h.jevCalls.length).toBe(0);
    expect(h.writes.length).toBe(0);
    const done = h.sent.find((m: any) => m.type === "refine_all_done");
    expect(done && done.stopped).toBe(true);
  });
});

// The Waiting for you card can send an edit of the rewrite in place of the
// rewrite. The edit is saved, and Put it back brings back the reply as it
// was before the refine.
describe("accepting a rewrite you edited", () => {
  test("the edit is saved, and Put it back brings back the reply", async () => {
    const original = "She stepped through and, suddenly, the cold just hit her.";
    const h = await armed(["She stepped through and the cold hit her."], { confirmBeforeSave: true });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(80);
    const ask = h.sent.find((m) => m.type === "confirm_refine");
    const edited = "She stepped through. The cold off the river hit her first.";
    await h.front({ type: "apply_refine", requestId: "a", chatId: "c1", messageId: "m2", before: ask.before, after: edited });
    await wait(50);
    expect(h.sent.find((m) => m.type === "refine_result" && m.requestId === "a").ok).toBe(true);
    expect(h.body("m2")).toBe(edited);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.sent.find((m) => m.type === "undo_result" && m.requestId === "u").ok).toBe(true);
    expect(h.body("m2")).toBe(original);
  });
});

// One change of a refine put back on its own. The panel sends the whole text
// with that change undone, and the after it worked from.
describe("putting back one change", () => {
  const original = "She stepped through and, suddenly, the cold just hit her.";
  const rewrite = "She stepped through and the cold hit her.";
  // The rewrite with the cut of ", suddenly," put back and the cut of "just" kept.
  const partly = "She stepped through and, suddenly, the cold hit her.";

  test("the change goes back, the rest stays, and Put it back still brings back the reply", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    await h.front({ type: "undo_part", requestId: "p1", chatId: "c1", messageId: "m2", expect: rewrite, text: partly });
    await wait(40);
    const done = h.sent.find((m: any) => m.type === "undo_part_result" && m.requestId === "p1");
    expect(done.ok).toBe(true);
    expect(done.after).toBe(partly);
    expect(h.body("m2")).toBe(partly);
    // The list the panel reads after a reload has the new after.
    await h.front({ type: "list_undoable", requestId: "l" });
    await wait(20);
    const listed = h.sent.find((m: any) => m.type === "undoable_list" && m.requestId === "l").list;
    expect(listed[0].after).toBe(partly);
    expect(listed[0].before).toBe(original);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u").ok).toBe(true);
    expect(h.body("m2")).toBe(original);
  });

  test("a card out of date writes nothing", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const writes = h.writes.length;
    await h.front({ type: "undo_part", requestId: "p1", chatId: "c1", messageId: "m2", expect: "something older", text: partly });
    await wait(40);
    const done = h.sent.find((m: any) => m.type === "undo_part_result" && m.requestId === "p1");
    expect(done.ok).toBe(false);
    expect(done.gone).toBeFalsy();
    expect(h.writes.length).toBe(writes);
    expect(h.body("m2")).toBe(rewrite);
  });

  test("a message changed since the refine is left as it is", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    h.edit("m2", "She stepped through. Somebody else wrote this.");
    const writes = h.writes.length;
    await h.front({ type: "undo_part", requestId: "p1", chatId: "c1", messageId: "m2", expect: rewrite, text: partly });
    await wait(40);
    const done = h.sent.find((m: any) => m.type === "undo_part_result" && m.requestId === "p1");
    expect(done.ok).toBe(false);
    expect(done.gone).toBe(true);
    expect(h.writes.length).toBe(writes);
    expect(h.body("m2")).toBe("She stepped through. Somebody else wrote this.");
  });

  test("with the refine added as a swipe, the swipe is written, and Put it back still takes it off", async () => {
    const msgs = chat() as any[];
    msgs[2].swipes = [original];
    msgs[2].swipe_id = 0;
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"], { asSwipe: true }, msgs);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    await h.front({ type: "undo_part", requestId: "p1", chatId: "c1", messageId: "m2", expect: rewrite, text: partly });
    await wait(40);
    let p = h.lastPatch("m2");
    expect(p.swipes).toEqual([original, partly]);
    expect(p.swipe_id).toBe(1);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    p = h.lastPatch("m2");
    expect(p.swipes).toEqual([original]);
    expect(h.sent.find((m: any) => m.type === "undo_result" && m.requestId === "u").ok).toBe(true);
  });
});

// Answer with edits. The model sends edits, and the code makes them in the
// text that was sent as {{message}}, so everything it did not quote stays
// exactly as it was. The result is then checked like any rewrite.
describe("an answer made of edits", () => {
  const EDITS_BLOCK = { id: "edits", name: "Edits", on: true, role: "user", text: "<hand_in_edits>\n{{edits_format}}\n</hand_in_edits>" };
  const PROTECT_ONLY = { id: "protect", name: "Protect", on: true, role: "user", text: "<protected>\n{{protect_notes}}\n</protected>" };
  const ASK_REFINED = "<how_to_answer>\nPut the rewritten message between <refined> and </refined>.\n</how_to_answer>";
  const EDITS_PROMPT = PROMPT.map((b: any) => (b.id === "answer" ? { ...b, text: ASK_REFINED } : b)).concat([EDITS_BLOCK, PROTECT_ONLY]);
  const ON = { answerEdits: true, blocks: EDITS_PROMPT, requireTags: true };

  // Two spaces after a period, a dash made of two hyphens and a line break
  // between paragraphs: the kind of thing a whole rewrite tidies away.
  const REPLY =
    "Pell knotted the line to the second piling, the one crusted with gull feathers and old tar.  " +
    "She counted the oars twice -- four, then four again -- and still felt short one.\n\n" +
    "\"Odile wants the skiff back by the low bell,\" she muttered.";
  const dock = (content = REPLY): Msg[] => [
    { id: "m0", role: "assistant", content: "The tide is out, and the mud smells of diesel." },
    { id: "m1", role: "user", content: "i check the boat" },
    { id: "m2", role: "assistant", content: content },
  ];
  const edit = (find: string, put: string) => "<edit><find>" + find + "</find><put>" + put + "</put></edit>";
  const edits = (...list: string[]) => "<EDITS>\n" + list.join("\n") + "\n</EDITS>";
  const made = (h: any) => h.sent.filter((m: any) => m.type === "edits_made");
  const run = async (answers: string[], over: any = {}, msgs = dock(), opts = {}) => {
    const h = await armed(answers, { ...ON, ...over }, msgs, opts);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    return h;
  };

  test("the edits are made, and every character they did not quote stays the same", async () => {
    const h = await run([edits(edit("crusted with gull feathers and old tar", "crusted with gull feathers and tar"), edit(" -- and still felt short one", ""))]);
    expect(h.body("m2")).toBe(
      "Pell knotted the line to the second piling, the one crusted with gull feathers and tar.  " +
        "She counted the oars twice -- four, then four again.\n\n" +
        "\"Odile wants the skiff back by the low bell,\" she muttered.",
    );
    expect(made(h)).toEqual([{ type: "edits_made", sent: 2, made: 2, failed: [] }]);
  });

  test("the prompt carries the request for edits and leaves out the request for the whole passage", async () => {
    const h = await armed(["x"], ON, dock());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    expect(whole).toContain("<hand_in_edits>\n" + (__testing as any).EDITS_FORMAT + "\n</hand_in_edits>");
    expect(whole).not.toContain("<how_to_answer>");
  });

  test("with the switch off, the block for edits is left out and the request for the whole passage is sent", async () => {
    const h = await armed(["x"], { ...ON, answerEdits: false }, dock());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    expect(whole).toContain("<how_to_answer>");
    expect(whole).not.toContain("hand_in_edits");
  });

  test("the reader's own wording is sent in place of the built-in text", async () => {
    const h = await armed(["x"], { ...ON, editsFormat: "List changes as <EDITS> with <edit><find></find><put></put></edit>." }, dock());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    expect(whole).toContain("List changes as <EDITS>");
    expect(whole).not.toContain("Send only the changes");
  });

  test("an empty box sends no request for edits, so the request for the whole passage stays", async () => {
    const h = await armed(["x"], { ...ON, editsFormat: "" }, dock());
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    expect(whole).toContain("<how_to_answer>");
    expect(whole).not.toContain("hand_in_edits");
  });

  test("a find that is in the passage twice takes the first place not already taken", async () => {
    const msgs = dock("The rope was wet, and the rope was cold, and Pell swore at both.");
    const one = await run([edits(edit("rope was", "line was"))], {}, msgs);
    expect(one.body("m2")).toBe("The line was wet, and the rope was cold, and Pell swore at both.");
    const two = await run([edits(edit("rope was", "line was"), edit("rope was", "cord was"))], {}, dock("The rope was wet, and the rope was cold, and Pell swore at both."));
    expect(two.body("m2")).toBe("The line was wet, and the cord was cold, and Pell swore at both.");
  });

  test("a find that is not in the passage is not made, the rest are, and the Log says which", async () => {
    const h = await run([edits(edit("gull feathers and old tar", "gull feathers and tar"), edit("the third piling", "the last piling"))]);
    expect(h.body("m2")).toContain("gull feathers and tar.  She");
    expect(h.body("m2")).toContain("second piling");
    const said = made(h)[0];
    expect(said.sent).toBe(2);
    expect(said.made).toBe(1);
    expect(said.failed).toEqual(['edit 2 looks for words that are not in the passage, so it was not made: "the third piling"']);
  });

  test("when none of the edits can be made, nothing is saved", async () => {
    const h = await run([edits(edit("the third piling", "the last piling"))]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /the model's one edit could not be made, so nothing was changed/.test(w))).toBe(true);
  });

  test("and with Ask again when a check fails, it is asked again", async () => {
    const h = await run([edits(edit("the third piling", "the last piling")), edits(edit("old tar", "tar"))], { retryRefine: 1 });
    expect(h.asked.length).toBe(2);
    expect(h.body("m2")).toContain("gull feathers and tar.  She");
  });

  test("<EDITS> with text in it and no <edit> tags is not read as no edits", async () => {
    const h = await run(["<EDITS>\ncut old from old tar\n</EDITS>"]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /edits could not be read/.test(w))).toBe(true);
  });

  test("an edit that overlaps one before it is not made", async () => {
    const h = await run([edits(edit("four, then four again", "four, then five"), edit("then four again --", "then four --"))]);
    expect(h.body("m2")).toContain("She counted the oars twice -- four, then five -- and still felt short one.");
    expect(made(h)[0].failed).toEqual(['edit 2 overlaps another edit, so it was not made: "then four again --"']);
  });

  test("an edit with no <put> is not made, since it could be read as a cut", async () => {
    const h = await run([edits("<edit><find> -- and still felt short one</find></edit>", edit("old tar", "tar"))]);
    expect(h.body("m2")).toContain("and still felt short one");
    expect(h.body("m2")).toContain("feathers and tar.");
    expect(made(h)[0].failed).toEqual(["edit 1 had no <put>, so it was not made"]);
  });

  test("a line break around a find or a put is layout, and is not looked for", async () => {
    const h = await run(["<EDITS>\n<edit>\n<find>\nold tar\n</find>\n<put>\ntar\n</put>\n</edit>\n</EDITS>"]);
    expect(h.body("m2")).toContain("gull feathers and tar.  She");
  });

  test("an answer cut off before </EDITS> is not saved", async () => {
    const h = await run(["<EDITS>\n" + edit("old tar", "tar") + "\n<edit><find>four, then"]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /cut off before it finished/.test(w))).toBe(true);
  });

  test("no edits at all means the reply already read well", async () => {
    const h = await run(["<EDITS></EDITS>"]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /already read well/.test(w))).toBe(true);
  });

  test("and words outside the tags are the model saying why", async () => {
    const h = await run(["The pacing works and the dialogue sounds like her.\n<EDITS>\n</EDITS>"]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /handed it back unchanged and said why/.test(w))).toBe(true);
  });

  test("the scorecard in <REFINE_NOTES> stays out of the reply", async () => {
    const h = await run(["<REFINE_NOTES>\nEchoes: 70. \"four, then four again\"\n</REFINE_NOTES>\n" + edits(edit("four, then four again", "four, twice"))]);
    expect(h.body("m2")).toContain("She counted the oars twice -- four, twice -- and");
    expect(h.body("m2")).not.toContain("REFINE_NOTES");
  });

  test("an answer with neither kind of tag is dropped while the prompt asks for edits", async () => {
    const h = await run(["Pell knotted the line to the second piling."]);
    expect(h.body("m2")).toBe(REPLY);
    expect(h.skipped().some((w: string) => /did not put its edits between <EDITS> tags/.test(w))).toBe(true);
  });

  test("a whole rewrite between <REFINED> tags is still taken", async () => {
    const whole = "Pell knotted the line to the second piling, the one crusted with gull feathers. She counted the oars twice, four and four, and still felt short one.\n\n\"Odile wants the skiff back by the low bell,\" she muttered.";
    const h = await run(["<REFINED>" + whole + "</REFINED>"]);
    expect(h.body("m2")).toBe(whole);
  });

  test("an edit can quote a stand-in for protected markup, and the markup comes back", async () => {
    const msgs = dock('Pell tied <font color="#3a6">the green line</font> to the piling, slowly, and then slowly again.');
    const h = await armed(["x"], ON, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    const sentAs = /Pell tied ([\s\S]*?) to the piling/.exec(whole)![1];
    expect(sentAs).toContain("[[AR");
    const back = await run([edits(edit(sentAs + " to the piling, slowly, and then slowly again.", sentAs + " to the piling."))], {}, dock('Pell tied <font color="#3a6">the green line</font> to the piling, slowly, and then slowly again.'));
    expect(back.body("m2")).toBe('Pell tied <font color="#3a6">the green line</font> to the piling.');
  });

  test("and an edit that drops a stand-in is refused", async () => {
    const msgs = dock('Pell tied <font color="#3a6">the green line</font> to the piling, slowly, and then slowly again.');
    const h = await armed(["x"], ON, msgs);
    await h.front({ type: "preview_prompt", requestId: "p", chatId: "c1", messageId: "m2" });
    await wait(50);
    const whole = h.sent.find((m) => m.type === "prompt_preview").messages.map((m: any) => m.content).join("\n");
    const sentAs = /Pell tied ([\s\S]*?) to the piling/.exec(whole)![1];
    const back = await run([edits(edit("Pell tied " + sentAs, "Pell tied the line"))], {}, dock('Pell tied <font color="#3a6">the green line</font> to the piling, slowly, and then slowly again.'));
    expect(back.body("m2")).toBe('Pell tied <font color="#3a6">the green line</font> to the piling, slowly, and then slowly again.');
    expect(back.skipped().some((w: string) => /dropped 2 pieces of formatting, such as color tags\. To save rewrites like this anyway, turn off Hide markup from the model/.test(w))).toBe(true);
  });

  test("a passage in quotation marks keeps them", async () => {
    const quoted = "\"Low bell, Pell. Not the high one.\"";
    const h = await run([edits(edit("Not the high one.", "Not high."))], {}, dock(quoted));
    expect(h.body("m2")).toBe("\"Low bell, Pell. Not high.\"");
  });

  test("with several rewrites at once, each answer's edits are made", async () => {
    const good = edits(edit("old tar", "tar"));
    const h = await run(["I can't help with that.", good], { refineAtOnce: true, refineAtOnceCount: 2 }, dock(), { delays: [5, 20] });
    expect(h.body("m2")).toContain("gull feathers and tar.  She");
  });

  test("a draft tried in the panel takes edits too", async () => {
    const h = await armed([edits(edit("the boat leeks", "the boat leaks"))], { ...ON, userBlocks: EDITS_PROMPT });
    await h.front({ type: "try_refine", requestId: "t", text: "i check if the boat leeks  again" });
    await wait(50);
    const got = h.sent.find((m) => m.type === "try_result");
    expect(got.ok).toBe(true);
    expect(got.after).toBe("i check if the boat leaks  again");
    expect(made(h)[0]).toMatchObject({ sent: 1, made: 1 });
  });

  test("with the switch off, an answer made of edits is not read as edits", async () => {
    const h = await run([edits(edit("old tar", "tar"))], { answerEdits: false });
    expect(h.body("m2")).toBe(REPLY);
    expect(made(h)).toEqual([]);
  });
});

// The panel is told just before a message's text is written, so it can copy
// what is on screen and fade from it to the new text.
describe("the panel hears before a message is written", () => {
  const original = "She stepped through and, suddenly, the cold just hit her.";
  const rewrite = "She stepped through and the cold hit her.";
  const partly = "She stepped through and, suddenly, the cold hit her.";
  // The landing for this message that came just before the write at this index.
  const toldBefore = (h: any, write: number) => {
    const at = h.patches[write].told;
    const last = h.sent[at - 1];
    return !!last && last.type === "landing" && last.chatId === "c1" && last.messageId === "m2" ? last : null;
  };
  // Letters and digits, as the panel reads the message on screen.
  const keyed = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
  // The mark is in the new text and not in the old, so the panel can tell the
  // write from any other change.
  const marks = (told: any, was: string, now: string) =>
    !!told && told.mark.length >= 24 && keyed(now).includes(told.mark) && !keyed(was).includes(told.mark);

  test("a refine", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    expect(h.body("m2")).toBe(rewrite);
    const told = toldBefore(h, h.patches.length - 1);
    expect(told).not.toBeNull();
    expect(told.mark).toBe(keyed(rewrite));
    expect(told.at).toBe("shesteppedthroughand".length);
    expect(told.end).toBe(false);
    expect(marks(told, original, rewrite)).toBe(true);
  });

  test("Put it back, and one change put back", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    await h.front({ type: "undo_part", requestId: "p1", chatId: "c1", messageId: "m2", expect: rewrite, text: partly });
    await wait(40);
    expect(h.body("m2")).toBe(partly);
    const part = toldBefore(h, h.patches.length - 1);
    expect(marks(part, rewrite, partly)).toBe(true);
    await h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });
    await wait(40);
    expect(h.body("m2")).toBe(original);
    const whole = toldBefore(h, h.patches.length - 1);
    // The mark reaches back 24 letters before the first difference.
    expect(whole.mark).toBe("hroughandsuddenlythecoldjusthither");
    expect(whole.at).toBe(24);
    expect(marks(whole, partly, original)).toBe(true);
  });

  test("a write that takes the end off says so, with the new end as the mark", async () => {
    const h = await armed(["<REFINED>" + rewrite + "</REFINED>"]);
    await h.ended({ chatId: "c1", messageId: "m2" });
    await wait(60);
    const shorter = "She stepped through and the cold.";
    await h.front({ type: "undo_part", requestId: "p2", chatId: "c1", messageId: "m2", expect: rewrite, text: shorter });
    await wait(40);
    expect(h.body("m2")).toBe(shorter);
    const told = toldBefore(h, h.patches.length - 1);
    expect(told.end).toBe(true);
    expect(told.mark).toBe(keyed(shorter).slice(-24));
    expect(keyed(shorter).endsWith(told.mark) && !keyed(rewrite).endsWith(told.mark)).toBe(true);
  });
});

describe("cuts never leave empty quotation marks", () => {
  const chatOf = (reply: string) => [{ id: "m1", role: "user", content: "Night." }, { id: "m2", role: "assistant", content: reply }];
  const sureAbout = (words: RegExp) => (_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const answers: any = {};
    for (const id of Object.keys(body.questions)) answers[id] = { type: "noul", noul: words.test(String(body.questions[id].instructions).slice(-300)) ? 0.99 : 0.01 };
    return { status: 200, body: JSON.stringify({ answers, model: "test-model" }) };
  };
  const run = async (reply: string, over: any, jev?: any) => {
    const h = await armed([], { refineOn: false, ...over }, chatOf(reply), jev ? { jev } : {});
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(120);
    return h;
  };
  test("Cut filler takes a quote whose every sentence is cut, with the tag that colors it", async () => {
    const h = await run('Wren shifted in her sleep. <font color="#C2D2FF">"Hnn... mmh..."</font> Her hand curled round the quilt.', { fillerOn: true, fillerTalk: false, fillerCutMax: 100 }, sureAbout(/Hnn|mmh/));
    expect(h.body("m2")).toBe("Wren shifted in her sleep. Her hand curled round the quilt.");
    const said = h.sent.find((x: any) => x.type === "refined");
    expect(said.swapped).toEqual(['"<font color="#C2D2FF">"Hnn... mmh..."</font>" cut as filler, 99% sure']);
  });
  test("a quote with a sentence left in it keeps its marks and its tag", async () => {
    const h = await run('Wren shifted in her sleep. <font color="#C2D2FF">"Hnn... Stay."</font> Her hand curled round the quilt.', { fillerOn: true, fillerTalk: false, fillerCutMax: 100 }, sureAbout(/Hnn/));
    expect(h.body("m2")).toBe('Wren shifted in her sleep. <font color="#C2D2FF">"Stay."</font> Her hand curled round the quilt.');
  });
  test("a word swap that cuts every sentence of a quote takes the quote", async () => {
    const h = await run('Wren shifted in her sleep. \u201cHnn. Hnn.\u201d Her hand curled round the quilt.', { swapOn: true, swaps: [{ find: "Hnn", put: "", same: true, cut: "sentence" }] });
    expect(h.body("m2")).toBe("Wren shifted in her sleep. Her hand curled round the quilt.");
  });
});


describe("swaps and cuts on every new reply only while their own switch is on", () => {
  const swaps = { refineOn: false, swapOn: true, swaps: [{ find: "kettle", put: "pot", same: true }] };
  const reply = () => [{ id: "m1", role: "user", content: "Tea?" }, { id: "m2", role: "assistant", content: "Bram set the kettle on the stove." }];
  test("off, a new reply is left as it is", async () => {
    const h = await armed([], { ...swaps, swapAuto: false }, reply());
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-off" });
    await wait(80);
    expect(h.body("m2")).toBe("Bram set the kettle on the stove.");
  });
  test("on, a new reply has its swaps made", async () => {
    const h = await armed([], { ...swaps, swapAuto: true }, reply());
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-on" });
    await wait(80);
    expect(h.body("m2")).toBe("Bram set the pot on the stove.");
  });
  test("off, a refine by hand still makes the swaps on its rewrite", async () => {
    const h = await armed(["<REFINED>Bram put the kettle on the stove.</REFINED>"], { ...swaps, swapAuto: false, swapYours: false }, reply());
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    await wait(150);
    expect(h.body("m2")).toBe("Bram put the pot on the stove.");
  });
});

describe("whether swaps, cuts and names go with a refine", () => {
  const swaps = { swapOn: true, swapYours: false, swaps: [{ find: "kettle", put: "pot", same: true }] };
  const chat = () => [{ id: "m1", role: "user", content: "I set the kettle down by the stove." }, { id: "m2", role: "assistant", content: "Bram set the kettle on the stove." }];
  const wrote = "<REFINED>Bram put the kettle on the stove.</REFINED>";
  const byHand = async (h: any, more: any = {}) => {
    await h.front({ type: "refine_now", requestId: "r" + Math.random(), chatId: "c1", messageId: "m2", ...more });
    await wait(150);
  };
  const finished = async (h: any) => {
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-" + Math.random() });
    await wait(150);
  };
  test("off, a refine by hand leaves the words in, whatever the box for new replies says", async () => {
    for (const swapAuto of [false, true]) {
      const h = await armed([wrote], { ...swaps, refineOn: false, swapAuto, swapRefine: false }, chat());
      await byHand(h);
      expect(h.body("m2")).toBe("Bram put the kettle on the stove.");
    }
  });
  test("off, a refine by hand that saves nothing does not swap either", async () => {
    const h = await armed([""], { ...swaps, refineOn: false, swapAuto: false, swapRefine: false }, chat());
    await byHand(h);
    expect(h.body("m2")).toBe("Bram set the kettle on the stove.");
    const on = await armed([""], { ...swaps, refineOn: false, swapAuto: false }, chat());
    await byHand(on);
    expect(on.body("m2")).toBe("Bram set the pot on the stove.");
  });
  test("off, a refine of your own message leaves the words in", async () => {
    const mine = "<REFINED>I put the kettle down by the stove.</REFINED>";
    const at = { messageId: "m1", mine: true };
    const off = await armed([mine], { ...swaps, refineOn: false, refineSide: "both", swapRefine: false }, chat());
    await byHand(off, at);
    expect(off.body("m1")).toBe("I put the kettle down by the stove.");
    const on = await armed([mine], { ...swaps, refineOn: false, refineSide: "both" }, chat());
    await byHand(on, at);
    expect(on.body("m1")).toBe("I put the pot down by the stove.");
  });
  test("off, the automatic refine swaps only while the box for new replies is on", async () => {
    const off = await armed([wrote], { ...swaps, refineOn: true, swapAuto: false, swapRefine: false }, chat());
    await finished(off);
    expect(off.body("m2")).toBe("Bram put the kettle on the stove.");
    const on = await armed([wrote], { ...swaps, refineOn: true, swapAuto: true, swapRefine: false }, chat());
    await finished(on);
    expect(on.body("m2")).toBe("Bram put the pot on the stove.");
  });
  test("off, the button for the latest reply still swaps", async () => {
    const h = await armed([], { ...swaps, refineOn: false, swapAuto: false, swapRefine: false }, chat());
    await h.front({ type: "swap_now", requestId: "s", chatId: "c1", messageId: "m2" });
    await wait(80);
    expect(h.body("m2")).toBe("Bram set the pot on the stove.");
  });
  test("settings saved before the box existed keep swapping with a refine", async () => {
    const h = await armed([wrote], { ...swaps, refineOn: true, swapAuto: false }, chat());
    await finished(h);
    expect(h.body("m2")).toBe("Bram put the pot on the stove.");
  });
});

describe("every word swap is used, however long the list", () => {
  test("a swap past the hundredth, and a word past the thirtieth in one swap, are swapped", async () => {
    const filler = Array.from({ length: 100 }, (_, k) => ({ find: "zzword" + k, put: "x", same: true }));
    const manyFinds = Array.from({ length: 34 }, (_, k) => "qqfind" + k).concat(["lantern"]).join("\n");
    const swaps = filler.concat([{ find: "kettle", put: "pot", same: true }, { find: manyFinds, put: "lamp", same: true }] as any);
    const reply = [{ id: "m1", role: "user", content: "Tea?" }, { id: "m2", role: "assistant", content: "Bram set the kettle by the lantern." }];
    const h = await armed([], { refineOn: false, swapOn: true, swapYours: false, swaps }, reply);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-many" });
    await wait(80);
    expect(h.body("m2")).toBe("Bram set the pot by the lamp.");
  });
});

describe("every prompt block is sent, however many there are", () => {
  test("a block past the sixtieth reaches the model", async () => {
    const blocks = Array.from({ length: 65 }, (_, k) => ({ id: "x" + k, on: true, role: "user", name: "", text: "Rule number " + k + " of the list." })).concat([{ id: "msg", on: true, role: "user", name: "", text: "{{message}}" }]);
    const reply = [{ id: "m1", role: "user", content: "Tea?" }, { id: "m2", role: "assistant", content: "Bram set the kettle on the stove and waited for it to boil." }];
    const h = await armed(["Bram set the kettle on the stove and waited for it to boil again."], { refineOn: true, blocks }, reply);
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g-blocks" });
    await wait(80);
    expect(JSON.stringify(h.asked)).toContain("Rule number 64 of the list.");
  });
});

describe("Stop reaches every part of a refine", () => {
  const REPLY = "Tamsin closed the shutters against the rain. Her breath caught. The lamp flickered on the sill.";
  const msgs = (): Msg[] => [
    { id: "m0", role: "assistant", content: "The inn is half empty tonight." },
    { id: "m1", role: "user", content: "i sit by the window" },
    { id: "m2", role: "assistant", content: REPLY },
  ];
  const settings = { fillerOn: true, fillerCutMax: 100, fillerEndRecheck: false };
  const sure = (init: any) => {
    const answers: Record<string, any> = {};
    for (const id of Object.keys(JSON.parse(init.body).questions)) answers[id] = { type: "noul", noul: 0.97 };
    return { status: 200, body: JSON.stringify({ answers }) };
  };

  test("while Cut filler asks, in a refine by hand", async () => {
    let h: any = null;
    let signal: any = null;
    h = await armed(["<REFINED>Tamsin shut the shutters on the rain. Her breath caught. The lamp flickered on the sill.</REFINED>"], settings, msgs(), {
      jev: async (_u: string, init: any) => {
        signal = init.signal;
        await h.front({ type: "cancel_refine", requestId: "s" });
        return sure(init);
      },
    });
    await h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    expect(h.jevCalls.length).toBe(1);
    expect(!!signal && signal.aborted).toBe(true);
    expect(h.writes.length).toBe(0);
    expect(h.sent.find((m: any) => m.type === "refine_result").stood).toBe(true);
    expect(h.sent.find((m: any) => m.type === "refine_stopped").stopped).toBeGreaterThan(0);
  });

  test("while Cut filler asks, from its own button", async () => {
    let h: any = null;
    h = await armed([], settings, msgs(), {
      jev: async (_u: string, init: any) => {
        await h.front({ type: "cancel_refine", requestId: "s" });
        return sure(init);
      },
    });
    await h.front({ type: "swap_now", requestId: "r", chatId: "c1", messageId: "m2", only: "filler" });
    expect(h.writes.length).toBe(0);
    const done = h.sent.find((m: any) => m.type === "swap_result");
    expect([done.ok, done.why]).toEqual([false, "you stopped it"]);
    expect(h.sent.some((m: any) => m.type === "swap_trouble")).toBe(false);
  });

  test("before the paid call is sent", async () => {
    const h = await armed(["<REFINED>x</REFINED>"], {}, msgs());
    const going = h.front({ type: "refine_now", requestId: "r", chatId: "c1", messageId: "m2" });
    // The panel hears of the ask just before it goes out.
    for (let i = 0; i < 400 && !h.sent.some((m: any) => m.type === "refine_progress"); i++) await Promise.resolve();
    expect(h.sent.some((m: any) => m.type === "refine_progress")).toBe(true);
    await h.front({ type: "cancel_refine", requestId: "s" });
    await going;
    expect(h.asked.length).toBe(0);
    expect(h.writes.length).toBe(0);
  });

  test("work still waiting behind another account", async () => {
    let open: any;
    const gate = new Promise<void>((r) => (open = r));
    const chatOf: any = msgs();
    const h = host(chatOf, ["<REFINED>Tamsin shut the shutters on the rain. Her breath caught. The lamp flickered on the sill.</REFINED>"], { asking: () => gate } as any);
    await h.front({ type: "set_settings", settings: { ...RULES } }, "u1");
    await h.front({ type: "set_settings", settings: { ...RULES } }, "u2");
    const first = h.front({ type: "refine_now", requestId: "a", chatId: "c1", messageId: "m2" }, "u1");
    await wait(20);
    const types = ["refine_now", "refine_all", "swap_now", "refine_selection", "try_refine"];
    const waiting = types.map((type, i) => h.front({ type, requestId: "w" + i, chatId: "c1", messageId: "m2", picked: "The lamp flickered", text: "i wait" }, "u2"));
    await wait(20);
    await h.front({ type: "cancel_refine", requestId: "s" }, "u2");
    open();
    await first;
    await Promise.all(waiting);
    expect(h.asked.filter((a: any) => a.userId === "u2").length).toBe(0);
    const ends = types.map((_t, i) => h.sent.find((m: any) => m.requestId === "w" + i && m.type !== "refine_ack"));
    expect(ends.map((m: any) => m && m.why)).toEqual(types.map(() => "stopped before it started"));
    expect(ends[1].stopped).toBe(true);
    // The first account's refine is untouched.
    expect(h.writes.length).toBe(1);
  });
});

describe("putting a refine back after swaps, swipes and a restart", () => {
  const NEW = "She stepped through and the cold hit her.";
  const last = (h: any, type: string) => h.sent.filter((m: any) => m.type === type).pop();

  test("a swap on text written since the refine can be put back", async () => {
    const h = await armed([NEW], { swapAuto: false, swapOn: true, swaps: [{ find: "lantern", put: "lamp" }] });
    await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
    h.edit("m2", "She held the lantern up high.");
    await h.front({ type: "swap_now", chatId: "c1", messageId: "m2", requestId: "b" });
    expect(h.body("m2")).toBe("She held the lamp up high.");
    await h.front({ type: "undo_refine", chatId: "c1", messageId: "m2", requestId: "c" });
    expect(last(h, "undo_result").ok).toBe(true);
    expect(h.body("m2")).toBe("She held the lantern up high.");
  });

  const threeSwipes = () => {
    const m: any = chat();
    m[2].swipes = [m[2].content, "The gate stood open.", "The road was empty."];
    m[2].swipe_id = 0;
    return m;
  };

  test("a refine added as a swipe goes back to the swipe it was made from", async () => {
    const h = await armed([NEW], { asSwipe: true }, threeSwipes());
    const was = h.body("m2");
    await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
    expect(h.lastPatch("m2").swipe_id).toBe(3);
    await h.front({ type: "undo_refine", chatId: "c1", messageId: "m2", requestId: "c" });
    const patch = h.lastPatch("m2");
    expect([patch.swipes.length, patch.swipe_id, patch.content]).toEqual([3, 0, was]);
  });

  test("and after a restart its swipe goes too, not only its text", async () => {
    const perUser: any = {};
    const h = await armed([NEW], { asSwipe: true, keepOriginal: true, keepPutBack: true }, threeSwipes(), { perUser });
    await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
    await wait(30);
    const now = threeSwipes();
    now[2].swipes.push(NEW);
    now[2].swipe_id = 3;
    now[2].content = NEW;
    const again = host(now, [], { perUser: Object.assign({}, h.perUser) } as any);
    await again.front({ type: "set_settings", settings: { ...RULES, asSwipe: true, keepOriginal: true, keepPutBack: true } });
    await again.front({ type: "list_undoable", requestId: "l" });
    await again.front({ type: "undo_refine", chatId: "c1", messageId: "m2", requestId: "c" });
    expect(last(again, "undo_result").ok).toBe(true);
    expect([again.lastPatch("m2").swipes.length, again.lastPatch("m2").swipe_id]).toEqual([3, 0]);
  });
});

describe("dialogue and code blocks at both ends of an answer", () => {
  const LINE = '"You are late, Bram, and the tide is, suddenly, just out past the second marker already."';
  const BETTER = '"You are late, Bram, and the tide is out past the second marker already."';

  test("a reply that is one line of dialogue keeps its quotes", async () => {
    const m: any = chat();
    m[2].content = LINE;
    const h = await armed(["<REFINED>" + BETTER + "</REFINED>"], {}, m);
    await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
    expect(h.body("m2")).toBe(BETTER);
  });

  test("so does a selected one", async () => {
    const m: any = chat();
    m[2].content = "She turned. " + LINE + " The door shut.";
    const h = await armed(["<REFINED>" + BETTER + "</REFINED>"], {}, m);
    await h.front({ type: "refine_selection", chatId: "c1", messageId: "m2", requestId: "a", picked: LINE, ahead: "She turned. " });
    expect(h.body("m2")).toBe("She turned. " + BETTER + " The door shut.");
  });

  test("a code block at each end keeps its fences", async () => {
    const at = (story: string) => '```json\n{"time":"21:40"}\n```\n\n' + story + "\n\n```\nlamp oil: two jars\n```";
    const m: any = chat();
    m[2].content = at("Orla set the lamp down and, suddenly, just looked at the road.");
    const h = await armed(["<REFINED>" + at("Orla set the lamp down and looked at the road.") + "</REFINED>"], { protectOn: false }, m);
    await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
    expect(h.body("m2")).toBe(at("Orla set the lamp down and looked at the road."));
  });
});

test("only apostrophes changing is not a softened rewrite", async () => {
  const m: any = chat();
  m[2].content = "For fuck\u2019s sake, she suddenly said. The shit\u2019s gone and the bastard\u2019s just gone too.";
  const h = await armed(["For fuck's sake, she said. The shit's gone and the bastard's gone too."], {}, m);
  await h.front({ type: "refine_now", chatId: "c1", messageId: "m2", requestId: "a" });
  expect(h.body("m2")).toBe("For fuck's sake, she said. The shit's gone and the bastard's gone too.");
});

test("the worn phrases of another account's chat are not listed", async () => {
  const h = host(chat(), [], { chatOwner: "u1" } as any);
  await h.front({ type: "set_settings", settings: { ...RULES } }, "u2");
  await h.front({ type: "list_worn", chatId: "c1", requestId: "w" }, "u2");
  const got = h.sent.find((m: any) => m.type === "worn_list");
  expect([got.requestId, got.list]).toEqual(["w", []]);
  expect(got.why).toContain("could not find that chat on your account");
});

describe("what is left where words were taken out", () => {
  const swap = async (text: string, one: any, more: any = {}) => {
    const m: any = chat();
    m[2].content = text;
    const h = await armed([], { swapOn: true, swapCutMax: 100, swaps: [one], ...more }, m);
    await h.front({ type: "swap_now", chatId: "c1", messageId: "m2", requestId: "a", only: "swaps" });
    return h.body("m2");
  };
  const hitched = { find: "breath hitched", put: "", cut: "sentence" };
  const barely = { find: "barely above a whisper", put: "" };

  test("a sentence between two quotations leaves both quotations", async () => {
    expect(await swap('"Go." Her breath hitched. "Now."', hitched)).toBe('"Go." "Now."');
    expect(await swap("\u00abGo.\u00bb Her breath hitched. \u00abNow.\u00bb", hitched)).toBe("\u00abGo.\u00bb \u00abNow.\u00bb");
    expect(await swap("\u00bbGo.\u00ab Her breath hitched. \u00bbNow.\u00ab", hitched)).toBe("\u00bbGo.\u00ab \u00bbNow.\u00ab");
  });

  test("a quotation whose every sentence is cut still goes with its quotes", async () => {
    // Cut filler, since a sentence swap leaves speech alone.
    const cut = async (text: string) => {
      const m: any = chat();
      m[2].content = text;
      const h = await armed([], { fillerOn: true, fillerTalk: false, fillerCutMax: 100, fillerEndRecheck: false }, m, {
        jev: (_u: string, init: any) => {
          const answers: any = {};
          const asked = JSON.parse(init.body).questions;
          for (const id of Object.keys(asked)) answers[id] = { type: "noul", noul: /breath hitched/.test(String(asked[id].instructions).slice(-300)) ? 0.99 : 0.01 };
          return { status: 200, body: JSON.stringify({ answers }) };
        },
      });
      await h.front({ type: "swap_now", chatId: "c1", messageId: "m2", requestId: "a", only: "filler" });
      return h.body("m2");
    };
    expect(await cut('She sat. "Her breath hitched." She left.')).toBe("She sat. She left.");
    expect(await cut("She sat. \u00bbHer breath hitched.\u00ab She left.")).toBe("She sat. She left.");
    // One quote mark short earlier in the line.
    expect(await cut('"Go, she said. "Her breath hitched." She left.')).toBe('"Go, she said. She left.');
    expect(await cut('"Go." Her breath hitched. "Now."')).toBe('"Go." "Now."');
  });

  test("words alone leave no empty pair, doubled dash or stray mark", async () => {
    expect(await swap("She spoke (barely above a whisper).", barely)).toBe("She spoke.");
    expect(await swap('She said "barely above a whisper" and left.', barely)).toBe("She said and left.");
    expect(await swap("She spoke \u2014 barely above a whisper \u2014 and left.", barely)).toBe("She spoke \u2014 and left.");
    expect(await swap("She spoke\u2014barely above a whisper.", barely)).toBe("She spoke.");
    expect(await swap("She spoke... barely above a whisper.", barely)).toBe("She spoke...");
    expect(await swap("She spoke. Barely above a whisper. He left.", barely)).toBe("She spoke. He left.");
    expect(await swap("One line.\n\nBarely above a whisper.\n\nNext line.", barely)).toBe("One line.\n\nNext line.");
    expect(await swap("- barely above a whisper\n- the rain", barely)).toBe("- the rain");
    expect(await swap('"Barely above a whisper is enough," he said.', barely)).toBe('"Is enough," he said.');
  });
});

describe("a refine that meets something unlikely", () => {
  const PLAIN = "She stepped through and, suddenly, the cold just hit her.";
  const MADE = "She stepped through and the cold hit her.";
  const one = (content: string) => [{ id: "m0", role: "assistant", content: "Hi there you." }, { id: "m1", role: "user", content: "go" }, { id: "m2", role: "assistant", content }] as Msg[];
  const five = () => {
    const out: any[] = [{ id: "m0", role: "assistant", content: "Hi there you." }];
    for (let i = 1; i < 6; i++) out.push({ id: "u" + i, role: "user", content: "go" }, { id: "r" + i, role: "assistant", content: PLAIN });
    return out as Msg[];
  };
  const press = (h: any, requestId = "a") => h.front({ type: "refine_now", requestId, chatId: "c1", messageId: "m2" });
  const undo = (h: any) => h.front({ type: "undo_refine", requestId: "u", chatId: "c1", messageId: "m2" });

  test("a stand-in the model made up or wrote twice is not saved", async () => {
    const red = (t: string) => `<font color="red">${t}</font>`;
    for (const [said, kept] of [
      ["[[AR1]]" + MADE + "[[AR2]]\n[[AR7]]", red(MADE)],
      ["[[AR1]]She stepped through [[AR1]]and the cold hit her.[[AR2]]", red(MADE)],
      ["[[AR1]]She stepped through [[AR9]] and the cold hit her.[[AR2]]", red(MADE)],
      ["[[AR1]]" + MADE + "[[AR2]]", red(MADE)],
    ]) {
      const h = await armed([said], {}, one(red(PLAIN)));
      await press(h);
      expect(h.body("m2")).toBe(kept);
    }
  });

  test("a reply that already holds the words of a stand-in can be refined", async () => {
    for (const c of ["[[AR3]]\n\n" + PLAIN, PLAIN + "\n[[AR2]]"]) {
      const h = await armed([MADE], {}, one(c));
      await press(h);
      expect([h.asked.length, h.body("m2").includes(MADE)]).toEqual([1, true]);
    }
  });

  test("a save that fails keeps what an earlier refine can put back", async () => {
    const h = await armed([MADE, "She went through and cold air hit her."], { refineAgain: true }, one(PLAIN));
    await press(h);
    expect(h.body("m2")).toBe(MADE);
    h.breakWrites();
    await press(h, "b");
    h.breakWrites(false);
    await undo(h);
    expect(h.body("m2")).toBe(PLAIN);
  });

  test("the newest refine can be put back after a restart with a full list kept", async () => {
    const list = Array.from({ length: 30 }, (_, i) => ({ text: "old " + i, at: 1000 + i, user: "u1", chatId: "cx", messageId: "x" + i, after: "new " + i }));
    const h = host(one(PLAIN), [MADE], { perUser: { "u1:putback.json": list } } as any);
    await h.front({ type: "set_settings", settings: { ...RULES, keepPutBack: true }, keep: true });
    await h.ended({ chatId: "c1", messageId: "m2", generationId: "g1" });
    await wait(80);
    expect(h.body("m2")).toBe(MADE);
    expect(h.perUser["u1:putback.json"].some((x: any) => x.messageId === "m2")).toBe(true);
    await undo(h);
    expect(h.body("m2")).toBe(PLAIN);
  });

  for (const ask of ["confirmBeforeSave", "swapAsk"])
    test("a whole chat is refined with no question for each reply, with " + ask + " on", async () => {
      const h = await armed([MADE], { [ask]: true, swapOn: true, swaps: [{ find: "cold", put: "chill" }] }, five());
      await h.front({ type: "refine_all", requestId: "a", chatId: "c1" });
      expect(h.sent.filter((m: any) => m.type === "confirm_refine").length).toBe(0);
      expect(h.sent.find((m: any) => m.type === "refine_all_done")).toMatchObject({ saved: 5, skipped: 0 });
      // One reply on its own still asks.
      const o = await armed([MADE], { [ask]: true, swapOn: true, swaps: [{ find: "cold", put: "chill" }] }, one(PLAIN));
      await press(o);
      expect([o.sent.filter((m: any) => m.type === "confirm_refine").length, o.body("m2")]).toEqual([1, PLAIN]);
    });

  test("Stop ends every run through a chat, and a new one is not stopped by it", async () => {
    const h = await armed([MADE], {}, five(), { slowMs: 20 } as any);
    const a = h.front({ type: "refine_all", requestId: "a", chatId: "c1" });
    const b = h.front({ type: "refine_all", requestId: "b", chatId: "c1" });
    await h.front({ type: "cancel_refine", requestId: "s" });
    await Promise.all([a, b]);
    const done = (id: string) => h.sent.find((m: any) => m.type === "refine_all_done" && m.requestId === id);
    expect([done("a").stopped, done("b").stopped]).toEqual([true, true]);
    await h.front({ type: "refine_all", requestId: "c", chatId: "c1" });
    expect(done("c").stopped).toBe(false);
  });

  test("over 500 words taken out of one reply leave nothing behind", async () => {
    const box = vm.createContext({ spindle: new Proxy(function () {}, { get: (_t, k): any => (k === Symbol.toPrimitive ? () => "" : () => undefined) }), console, setTimeout, clearTimeout });
    vm.runInContext(SRC, box);
    const out = box.swapWords("a* b ".repeat(600), box.swapRulesFrom([{ find: "*" }]), () => "", 100).text;
    expect(/[\uE000-\uF8FF]/.test(out)).toBe(false);
  });
});
