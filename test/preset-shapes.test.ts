// Whole replies in the shapes presets have a model write, and in other
// languages. Every name and line is made up. The same replies are used in Auto
// Retry, Auto Refine and Auto Foley, so a shape one of them reads wrong is
// looked at in all three.
import { expect, test, describe } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const nothing: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : nothing), apply: () => nothing });
const box: any = { spindle: nothing, console, setTimeout, clearTimeout, setInterval, clearInterval, URL, TextEncoder, TextDecoder, AbortController };
vm.createContext(box);
vm.runInContext(readFileSync(new URL("../dist/backend.js", import.meta.url), "utf8"), box);


const A = "Teodor shut the ledger and pushed the lamp aside.";
const Z = "Rain ticked on the shutters, and the street below had emptied out.";
const STORY = A + " " + Z;

// A name, the reply, the words that are story and the words that are not.
const REPLIES: Array<[string, string, string[], string[]]> = [
  // A tag that sets a color and a tone around a line of dialogue.
  ["a toned line", `${A}\n\n<copper:low>"Stay here."</copper:low> He stood.\n\n${Z}`, ["Stay here", "He stood", "emptied out"], []],
  ["a toned line closed by the color alone", `${A}\n\n<copper:low>"Stay here."</copper> He stood.\n\n${Z}`, ["Stay here", "He stood", "emptied out"], []],
  ["a tone with a setting of its own", `${A} <copper:lean:left>"Which door?"</copper> ${Z}`, ["Which door", "emptied out"], []],
  ["toned narration", `${A}\n\n<copper:slow>The quay went dark.</copper>\n\n${Z}`, ["quay went dark", "emptied out"], []],
  ["a toned line with no closer", `${A}\n\n<copper:low>"Stay here," he said.\n\n${Z}`, ["Stay here", "emptied out"], []],
  ["a reply that ends on a toned line", `${STORY}\n\n<copper:low>"Stay here."</copper>`, ["Stay here"], []],
  ["a reply that is one toned line", `<copper:low>"Stay here."</copper:low>`, ["Stay here"], []],
  ["a toned line with other quote marks", `${A} <copper:low>\u00ab Reste ici. \u00bb</copper:low> <copper:low>\u300cここにいて。\u300d</copper:low> ${Z}`, ["Reste ici", "ここにいて", "emptied out"], []],
  // The same names used for data.
  ["a toned line and a tracker", `${A} <copper:low>"Stay here."</copper:low> ${Z}\n\n<ledger:room>\nTannery loft\n</ledger:room>\n<ledger:thought>"He is hiding the key."</ledger:thought>`, ["Stay here", "emptied out"], ["Tannery loft", "hiding the key"]],
  ["a tracker with its last block left open", `${A} <copper:low>"Stay here."</copper:low> ${Z}\n\n<ledger:room>\nTannery loft\n</ledger:room>\n<ledger:rant>\n"The dice were loud`, ["Stay here", "emptied out"], ["Tannery loft", "dice were loud"]],
  ["a tracker with one name around it", `${STORY}\n<ledger>\n<ledger:room>Tannery loft</ledger:room>\n<ledger:rant>The dice were loud\n</ledger>`, ["emptied out"], ["Tannery loft", "dice were loud"]],
  ["a tracker with spaces in its names", `${STORY}\n\n<ledger: room>\nTannery loft\n</ledger: room>`, ["emptied out"], ["Tannery loft"]],
  ["a tracker first, its names spaced on one side only", `<ledger: room>\nTannery loft\n</ledger:room>\n\n${STORY}`, ["pushed the lamp", "emptied out"], ["Tannery loft"]],
  ["a card with a hyphen in its name and a quotation in it", `<tide-card>"The tide is low"</tide-card>\n\n${STORY}`, ["emptied out"], ["tide is low"]],
  // A cue an extension has the model write, with nothing in it, and choices.
  ["a cue on its own line at the end", `${STORY}\n\n<stagecue scene="fog" light="dim"></stagecue>`, ["emptied out"], []],
  ["a cue at the end with no closer", `${STORY}\n\n<stagecue scene="fog" light="dim">`, ["emptied out"], []],
  ["a cue that starts a paragraph", `<stagecue sound="gate"></stagecue>${A}\n\n${Z}`, ["pushed the lamp", "emptied out"], []],
  ["a cue and choices", `${STORY}\n<stagecue scene="fog"></stagecue>\n<stage-choice>Open the hatch</stage-choice>\n<stage-choice>Stay by the lamp</stage-choice>`, ["emptied out"], ["Open the hatch", "Stay by the lamp"]],
  ["a comment left open at the end", `${STORY}\n\n<!-- lamp oil: low\nmood: "wary"`, ["emptied out"], ["lamp oil", "wary"]],
  ["a tracker written as JSON, left open", `${STORY}\n\n\`\`\`json\n{"oil": "lamp oil",\n\n "mood": "wary"`, ["emptied out"], ["lamp oil", "wary"]],
  ["a tracker in a code block with no name, left open", `${STORY}\n\n\`\`\`\noil: lamp oil\nmood: wary`, ["emptied out"], ["lamp oil", "wary"]],
  ["a finished code block, then the last of the story", `${A}\n\`\`\`json\n{"oil": "lamp oil"}\n\`\`\`\n${Z}`, ["pushed the lamp", "emptied out"], ["lamp oil"]],
  ["the closing mark of a code block alone, then story", `${A}\n\`\`\`\n\n${Z}`, ["pushed the lamp", "emptied out"], []],
  ["words with an effect", `${A} "<span data-look="shake">Stay here,</span>" he said. ${Z}`, ["Stay here", "emptied out"], []],
];

// A finished reply, with the words spoken in it, and a reply cut short.
const LANGUAGES: Array<[string, string, string[], string]> = [
  ["Spanish", "\u2014No abras la puerta \u2014dijo Inés, sin levantar la vista del mapa.\n\nEl farol se apagó. «¿Quién anda ahí?», preguntó Bruno.", ["No abras la puerta", "Quién anda ahí"], "Inés dobló el mapa. «No abras la"],
  ["Portuguese", "\u2014 Não abra a porta \u2014 disse Lia, sem tirar os olhos do mapa.\n\nO lampião apagou. \"Quem está aí?\", perguntou Caio.", ["Não abra a porta", "Quem está aí"], "Lia dobrou o mapa. \"Não abra a"],
  ["French", "« N'ouvre pas la porte », dit Agathe sans lever les yeux de la carte.\n\n\u2014 Qui est là ?", ["N'ouvre pas la porte", "Qui est là"], "Agathe plia la carte. « N'ouvre pas la"],
  ["German", "\u201eMach die Tür nicht auf\u201c, sagte Greta, ohne von der Karte aufzusehen.\n\nDie Lampe erlosch. »Wer ist da?«, fragte Jonas.", ["Mach die Tür nicht auf", "Wer ist da"], "Greta faltete die Karte. \u201eMach die Tür"],
  ["German, a short word", "Jonas rief \u201eHalt\u201c und lief los.", ["Halt"], "Jonas rief \u201eHalt"],
  ["Italian", "«Non aprire la porta» disse Livia, senza alzare gli occhi dalla mappa.", ["Non aprire la porta"], "Livia piegò la mappa. «Non aprire la"],
  ["Russian", "\u2014 Не открывай дверь, \u2014 сказала Вера, не поднимая глаз от карты.\n\nЛампа погасла. «Кто там?» \u2014 спросил Илья.", ["Не открывай дверь", "Кто там"], "Вера сложила карту. «Не открывай"],
  ["Polish", "\u201eNie otwieraj drzwi\u201d, powiedziała Zofia, nie odrywając wzroku od mapy.", ["Nie otwieraj drzwi"], "Zofia złożyła mapę. \u201eNie otwieraj"],
  ["Chinese", "\u201c别开门。\u201d林岚说，眼睛没有离开地图。\n\n灯灭了。「谁在那里？」陈默问。", ["别开门", "谁在那里"], "林岚把地图折好。\u201c别开"],
  ["Japanese", "「ドアを開けないで」と美緒は地図から目を離さずに言った。\n\n明かりが消えた。『誰だ？』と蓮が尋ねた。", ["ドアを開けないで", "誰だ"], "美緒は地図をたたんだ。「ドアを開け"],
  ["Korean", "\"문 열지 마.\" 서윤이 지도에서 눈을 떼지 않고 말했다.\n\n불이 꺼졌다. \u201c거기 누구야?\u201d 도현이 물었다.", ["문 열지 마", "거기 누구야"], "서윤이 지도를 접었다. \"문 열지"],
  ["Arabic", "«لا تفتح الباب»، قالت ليان دون أن ترفع عينيها عن الخريطة.\n\nانطفأ المصباح. \"من هناك؟\" سأل سامر.", ["لا تفتح الباب", "من هناك"], "طوت ليان الخريطة. «لا تفتح"],
  ["Hindi", "\"दरवाज़ा मत खोलो,\" मीरा ने नक्शे से नज़र हटाए बिना कहा।\n\nदीया बुझ गया। \u201cकौन है वहाँ?\u201d अर्जुन ने पूछा।", ["दरवाज़ा मत खोलो", "कौन है वहाँ"], "मीरा ने नक्शा मोड़ा। \"दरवाज़ा मत"],
  ["Thai", "\"อย่าเปิดประตู\" มาลีพูดโดยไม่ละสายตาจากแผนที่\n\nตะเกียงดับลง \u201cใครอยู่ตรงนั้น\u201d ธันวาถาม", ["อย่าเปิดประตู", "ใครอยู่ตรงนั้น"], "มาลีพับแผนที่ \"อย่าเปิด"],
  ["Turkish", "\"Kapıyı açma,\" dedi Elif, gözlerini haritadan ayırmadan.\n\nFener söndü. \u201cKim var orada?\u201d diye sordu Kerem.", ["Kapıyı açma", "Kim var orada"], "Elif haritayı katladı. \"Kapıyı"],
];
const blank = (t: string) => t.replace(/ /g, "\u2800");

const sent = (t: string): string => box.shieldReply(box.splitThinking(t).body).text;

describe("what a preset has the model write", () => {
  for (const [name, reply, story, data] of REPLIES)
    test(name, () => {
      for (const w of story) expect(sent(reply)).toContain(w);
      for (const w of data) expect(sent(reply)).not.toContain(w);
      // What was hidden goes back as it was.
      const got = box.shieldReply(reply);
      expect(box.unshield(got.start + got.text + got.end, got.parts).text).toBe(reply);
    });
  test("a comment left open in front of the story hides none of it", () => {
    expect(sent("<!-- lamp oil: low\n\n" + STORY)).toContain("emptied out");
  });
  // At the end of a reply, a tracker in one of the reader's Extra thinking tag
  // names that the reply stopped inside, or that lost its opening tag, and
  // working written after the story.
  for (const [name, end] of [
    ["a listed tracker left open", "<tide_state>\nlamp oil: low\nmood: wary"],
    ["a listed tracker left open, with tags inside", "<tide_state>\n<oil>low lamp oil</oil>\n<mood>wa"],
    ["a listed tracker's closing tag alone", "</tide_state>"],
    ["working after the story", "<think>\nlamp oil is low, so next he goes out\n</think>"],
    ["working after the story, left open", "<think>\nlamp oil is low, so"],
  ]) for (const gap of ["\n", "\n\n"]) for (const on of [true, false])
    test(`${name}, after ${gap.length} line break(s), Hide markup ${on ? "on" : "off"}: only the story is sent, and it goes back`, () => {
      box.setThinkTags("tide_state"); vm.runInContext("protectOn = " + on, box);
      const reply = STORY + gap + end, cut = box.splitThinking(reply), got = box.shieldReply(cut.body);
      expect(got.text).toBe(STORY);
      expect(cut.head + box.unshield(got.start + got.text + got.end, got.parts).text + cut.tail).toBe(reply);
      box.setThinkTags(""); vm.runInContext("protectOn = true", box);
    });
  test("what a character thinks, in a thought tag at the end, is refined with Hide markup off", () => {
    vm.runInContext("protectOn = false", box);
    expect(sent(STORY + "\n\n<thought>He should have locked the hatch.</thought>")).toContain("locked the hatch");
    vm.runInContext("protectOn = true", box);
  });
  test("a cue on its own line at the end is not sent, and goes back", () => {
    const got = box.shieldReply(`${STORY}\n\n<stagecue scene="fog"></stagecue>`);
    expect(got.text).toBe(STORY);
    expect(box.unshield(got.end, got.parts).text).toBe('\n\n<stagecue scene="fog"></stagecue>');
    // One with words after it is sent as a stand-in, so it keeps its place.
    expect(box.shieldReply(`${A} <stagecue scene="fog"></stagecue> ${Z}`).text).toContain("[[AR1]]");
  });
  test("blank Braille characters between words become spaces, and a picture drawn in Braille stays", () => {
    const t = `${A} "Stay here," he said. ${Z}`;
    expect(box.splitThinking(blank(t)).body).toBe(t);
    const picture = "\u28ff\u2800\u2800\u28ff\n\u28ff\u2800\u28c0\u28ff";
    expect(box.splitThinking(A + "\n" + picture).body).toBe(A + "\n" + picture);
  });
});

const AIM = "<mill:aim>\n<want>dry flour</want>\n<thoughts>The miller owes me.</thoughts>\n<step>one sack moved</step>\n</mill:aim>";
const HALVES = ["<beacon", "<beacon ki", "<beacon kind=", '<beacon kind="lo', '<beacon kind="low" to', "<b", "</", "</bea", "<beacon-row", "<ledger:", "<!-"];

describe("a tracker with a block named like thinking in it, and a tag cut in half", () => {
  const LISTED = "<tide_state>\n<oil>low</oil>\n<thoughts>The miller owes me.</thoughts>\n<step>one sack moved</step>\n</tide_state>";
  for (const [name, block, list] of [["another extension's", AIM, ""], ["one in the reader's list", LISTED, "tide_state"], ["left open", AIM.replace("\n</mill:aim>", ""), ""]])
    test(name + ": the story is sent, the tracker is not, and all of it goes back", () => {
      box.setThinkTags(list);
      const reply = STORY + "\n\n" + block;
      const cut = box.splitThinking(reply);
      const got = box.shieldReply(cut.body);
      expect(got.text).toBe(STORY);
      expect(cut.head + box.unshield(got.start + got.text + got.end, got.parts).text + cut.tail).toBe(reply);
      box.setThinkTags("");
    });
  test("thinking that names a tracker's tag is still thinking", () => {
    for (const lead of ["<think>\nEnd with\n<mill:aim>\nand its fields.\n</think>\n\n", "The plan: two lines.\n\n<think>\nEnd with\n<mill:aim>\n</think>\n\n"]) {
      const cut = box.splitThinking(lead + STORY + "\n\n" + AIM);
      expect(cut.head).toBe(lead);
      expect(cut.body).toContain(STORY);
    }
  });
  for (const half of HALVES)
    test("half a tag is hidden: " + half, () => {
      const reply = STORY + "\n" + half;
      const got = box.shieldReply(reply);
      expect(got.text).not.toContain("<");
      expect(box.unshield(got.start + got.text + got.end, got.parts).text).toBe(reply);
    });
  test("a long or awkward reply is read quickly", () => {
    box.setThinkTags("tide_state");
    const long = [
      STORY + "\n\n<tide_state>\n" + "<oil>low</oil>\n".repeat(4000),
      STORY + ("\n\n" + AIM).repeat(400),
      STORY + "\n" + "<beacon ".repeat(6000),
      STORY + '\n<beacon ' + 'kind="low" '.repeat(6000),
      STORY + '\n<beacon ' + "a ".repeat(6000),
      STORY + "\n" + "<thoughts>\n<mill:aim>\n".repeat(1500),
    ];
    for (const t of long) {
      const from = performance.now();
      const cut = box.splitThinking(t);
      box.shieldReply(cut.body);
      expect(performance.now() - from).toBeLessThan(1500);
    }
    box.setThinkTags("");
  });
  test("words after a < that is not a tag are sent", () => {
    for (const t of ["The count was x <y", "He wrote I <3 you", "if x<y then stop"]) expect(box.shieldReply(t).text).toBe(t);
  });
});

describe("a status line with a bold label", () => {
  for (const line of ["**HP:** 40/60", "**Oil Left**: 3.5", "- **Fondness:** +7%"])
    test("not sent: " + line, () => expect(box.shieldReply(STORY + "\n\n" + line).text).not.toMatch(/HP|Oil|Fond/));
  for (const line of ["**Mara:** There are 3 of them.", "**Mara:** 3 of them left."])
    test("still sent: " + line, () => expect(box.shieldReply(STORY + "\n\n" + line).text).toContain("of them"));
});

describe("other languages", () => {
  for (const [name, reply] of LANGUAGES)
    test(name + ": plain prose is sent as it is, and every sentence is found", () => {
      expect(sent(reply)).toBe(reply);
      const found = box.sentencesOf(reply).map((s: any) => reply.slice(s.start, s.end));
      expect(found.join("").replace(/\s/g, "")).toBe(reply.replace(/\s/g, ""));
      expect(found.length).toBeGreaterThanOrEqual(reply.split("\n\n").length);
    });
  test("a sentence ends inside German quotation marks, and at a Hindi or an Arabic mark", () => {
    const parts = (t: string) => box.sentencesOf(t).map((s: any) => t.slice(s.start, s.end));
    expect(parts("\u201eBleib hier.\u201c Er stand auf.")).toEqual(["\u201eBleib hier.\u201c", "Er stand auf."]);
    expect(parts("दीया बुझ गया। मीरा उठी।")).toEqual(["दीया बुझ गया।", "मीरा उठी।"]);
    expect(parts("من هناك؟ وقف سامر.")).toEqual(["من هناك؟", "وقف سامر."]);
  });
  test("a word after German dialogue is not taken for dialogue", () => {
    const t = "\u201eBleib hier\u201c, sagte Greta leise.";
    expect(box.inTalk(t, t.indexOf("Bleib"))).toBe(true);
    expect(box.inTalk(t, t.indexOf("Greta"))).toBe(false);
    const u = "»Bleib hier«, sagte Greta leise.";
    expect(box.inTalk(u, u.indexOf("Bleib"))).toBe(true);
    expect(box.inTalk(u, u.indexOf("Greta"))).toBe(false);
  });
  test("narration after German dialogue is still counted", () => {
    expect(box.narrationOf("\u201eBleib hier\u201c, sagte Greta leise.")).toContain("sagte Greta leise");
  });
});
