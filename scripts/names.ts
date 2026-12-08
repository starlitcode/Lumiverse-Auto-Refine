// Writes the name pool for Fresh names from Wikidata, which is CC0.
//
//   bun scripts/names.ts            asks Wikidata, then writes the pool
//   bun scripts/names.ts --cached   writes the pool from the answers kept
//
// For each naming tradition, it asks for the given names of the people who
// hold a citizenship in it, split by sex and counted, the family names the
// same way, and the names of small places in it. The answers are kept in
// scripts/names-cache, which git ignores, so a second run asks again only
// for what failed. The pool is written between the two NAME_POOL marks at
// the end of src/backend.ts, since the backend is one file with no imports.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// bornBefore: only people born before this year are counted, for a
// tradition of the past. Some of its states lasted into modern times.
// gendered: family names have a form for women and one for men, such as
// Ivanova and Ivanov. Wikidata often files a woman under the form for men,
// so this cannot be told from the counts, and is set by hand.
// kinds: the classes a country files its villages and towns under, beside
// village, town and hamlet. links: the range of Wikipedia pages a place may
// have, which keeps out cities and places with no page at all.
type Tradition = { key: string; countries: string[]; bornBefore?: number; gendered?: boolean; kinds?: string[]; links?: [number, number] };

// The countries each tradition takes its names from, by Wikidata id. The
// keys and their order are the backend's NAME_TRADITIONS.
const TRADITIONS: Tradition[] = [
  { key: "english", countries: ["Q145", "Q30", "Q16", "Q408", "Q664"] },
  { key: "irish", countries: ["Q27"] },
  { key: "french", countries: ["Q142"] },
  { key: "german", countries: ["Q183", "Q40"] },
  { key: "dutch", countries: ["Q29999", "Q55"] },
  { key: "nordic", countries: ["Q34", "Q20", "Q35", "Q756617"] },
  { key: "finnish", countries: ["Q33"] },
  { key: "italian", countries: ["Q38"], kinds: ["Q747074", "Q1134686"] },
  { key: "spanish", countries: ["Q29"] },
  { key: "latin_american", countries: ["Q96", "Q414", "Q739", "Q298", "Q419", "Q717", "Q241"] },
  { key: "portuguese", countries: ["Q45", "Q155"], kinds: ["Q1131296", "Q13526752", "Q13217644"], links: [1, 40] },
  { key: "west_slavic", countries: ["Q36", "Q213", "Q214"], gendered: true },
  { key: "east_slavic", countries: ["Q159", "Q212", "Q184"], gendered: true },
  { key: "south_slavic", countries: ["Q403", "Q224", "Q225", "Q219", "Q215", "Q221", "Q236"] },
  { key: "hungarian", countries: ["Q28"], kinds: ["Q2590631"], links: [2, 40] },
  { key: "romanian", countries: ["Q218"] },
  { key: "baltic", countries: ["Q37", "Q211", "Q191"], gendered: true },
  { key: "greek", countries: ["Q41"], gendered: true },
  { key: "turkish", countries: ["Q43"] },
  { key: "caucasus", countries: ["Q399", "Q230", "Q227"] },
  { key: "arabic", countries: ["Q79", "Q851", "Q822", "Q858", "Q796", "Q810", "Q1028", "Q262", "Q948", "Q1016"] },
  { key: "persian", countries: ["Q794", "Q889"] },
  { key: "hebrew", countries: ["Q801"], kinds: ["Q161387", "Q917146"], links: [1, 40] },
  { key: "south_asian", countries: ["Q668", "Q843", "Q902", "Q854", "Q837"] },
  { key: "chinese", countries: ["Q148", "Q865", "Q8646"] },
  { key: "japanese", countries: ["Q17"], kinds: ["Q1059478", "Q4174776"], links: [2, 40] },
  { key: "korean", countries: ["Q884", "Q423"], kinds: ["Q483515", "Q42132", "Q483519"] },
  { key: "vietnamese", countries: ["Q881"], kinds: ["Q2389082", "Q1070942", "Q27942327"] },
  { key: "filipino", countries: ["Q928"], kinds: ["Q24764"], links: [2, 40] },
  { key: "malay_indonesian", countries: ["Q252", "Q833"] },
  { key: "west_african", countries: ["Q1033", "Q117", "Q1041", "Q1009", "Q1008", "Q912"] },
  { key: "east_african", countries: ["Q114", "Q924", "Q115", "Q1036", "Q1037"] },
  { key: "southern_african", countries: ["Q258", "Q954", "Q953", "Q963"] },
  // Kingdoms of Europe before 1700, for people who lived then.
  { key: "medieval_european", countries: ["Q179876", "Q70972", "Q12548", "Q179293", "Q230791", "Q4948", "Q1649871", "Q215443", "Q170072", "Q171150"], bornBefore: 1700 },
];

const FEMALE = "Q6581072";
const MALE = "Q6581097";
const PER_LIST = 220;
const PLACES = 220;
const ENDPOINT = "https://query.wikidata.org/sparql";
const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "scripts", "names-cache");
const cachedOnly = process.argv.includes("--cached");

// The ids of the names held by people of one sex in one country, with how
// many hold each, for one property: P735 given name or P734 family name.
// The labels are read after, in labelsQuery, which keeps a large country
// under Wikidata's time limit.
function peopleQuery(country: string, sex: string, prop: string, bornBefore?: number): string {
  return (
    "SELECT ?x (COUNT(?p) AS ?n) WHERE { " +
    "?p wdt:P27 wd:" + country + "; wdt:P21 wd:" + sex + "; wdt:" + prop + " ?x . " +
    (bornBefore ? "?p wdt:P569 ?born FILTER(YEAR(?born) < " + bornBefore + ") " : "") +
    "} GROUP BY ?x HAVING(COUNT(?p) > 2) ORDER BY DESC(?n) LIMIT 700"
  );
}

function labelsQuery(ids: string[]): string {
  return (
    "SELECT ?x ?name WHERE { VALUES ?x { " + ids.map((q) => "wd:" + q).join(" ") + " } " +
    '?x rdfs:label ?name FILTER(LANG(?name) = "en") }'
  );
}

function placesQuery(country: string, t: Tradition): string {
  const kinds = ["Q532", "Q3957", "Q5084"].concat(t.kinds || []).map((k) => "wd:" + k).join(" ");
  const [low, high] = t.links || [2, 12];
  return (
    "SELECT DISTINCT ?name WHERE { " +
    "VALUES ?kind { " + kinds + " } ?s wdt:P17 wd:" + country + "; wdt:P31 ?kind; wikibase:sitelinks ?links . " +
    "FILTER(?links >= " + low + " && ?links <= " + high + ") " +
    '?s rdfs:label ?name FILTER(LANG(?name) = "en") ' +
    "} LIMIT 1500"
  );
}

async function ask(file: string, query: string): Promise<string> {
  const path = join(CACHE, file);
  if (existsSync(path)) return readFileSync(path, "utf8");
  if (cachedOnly) throw new Error(file + " is not in the cache");
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res: Response;
    let body = "";
    try {
      res = await fetch(ENDPOINT + "?query=" + encodeURIComponent(query), {
        headers: { Accept: "text/csv", "User-Agent": "lumiverse-auto-refine name pool script" },
      });
      body = await res.text();
    } catch (e: any) {
      // A connection cut while Wikidata works on a long query.
      console.log("  " + file + ": " + ((e && e.code) || "no answer") + ", try " + attempt);
      await new Promise((r) => setTimeout(r, 15000 * attempt));
      continue;
    }
    // Past its time limit, Wikidata can send part of a table and then an
    // error, with status 200. That answer is not kept.
    if (res.ok && /Exception|at org\.|at java\./.test(body)) {
      console.log("  " + file + ": cut short, try " + attempt);
      await new Promise((r) => setTimeout(r, 15000 * attempt));
      continue;
    }
    if (res.ok) {
      writeFileSync(path, body);
      return body;
    }
    console.log("  " + file + ": " + res.status + ", try " + attempt);
    if (res.status === 400) break;
    await new Promise((r) => setTimeout(r, 15000 * attempt));
  }
  // One country that cannot be read leaves the rest of the tradition. It is
  // not kept, so the next run asks again.
  console.log("  " + file + " could not be read from Wikidata, so it is left out");
  return "x\n";
}

function rows(csv: string): string[][] {
  const out: string[][] = [];
  for (const line of csv.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { cells.push(cur); cur = ""; }
      else cur += ch;
    }
    cells.push(cur);
    out.push(cells);
  }
  return out;
}

// One word in the Latin alphabet, with letters that carry marks, an
// apostrophe or a hyphen inside it. A name in another script, with a number
// in it, or written as an initial is left out.
const NAME = /^\p{Lu}[\p{Ll}\p{M}]+(?:['’\-]\p{L}[\p{Ll}\p{M}]+)?$/u;
// Thị and Văn are Vietnamese middle names that mark a woman or a man.
// Wikidata files them as given names, but nobody is called by them alone.
const NOT_ALONE = new Set(["Thị", "Văn"]);
function goodName(n: string): boolean {
  return !NOT_ALONE.has(n) && NAME.test(n) && n.length >= 2 && n.length <= 14 && /^[\p{Script=Latin}\p{M}'’\-]+$/u.test(n);
}
// A place may be two or three words, such as Little Hadham.
function goodPlace(n: string): boolean {
  const words = n.split(" ");
  return words.length <= 3 && n.length <= 22 && words.every((w) => NAME.test(w) || /^(?:de|la|le|di|da|do|am|an|im|op|aan|y)$/.test(w));
}

const idOf = (url: string) => String(url).replace(/^.*\//, "");

// For each country of a tradition, the names held by each sex, added up by
// label, so the same name in two countries counts once with both counts.
async function counted(t: Tradition, what: string, prop: string): Promise<Map<string, { f: number; m: number }>> {
  const byId = new Map<string, { f: number; m: number }>();
  for (const c of t.countries)
    for (const [sex, k] of [[FEMALE, "f"], [MALE, "m"]] as const) {
      const csv = await ask(t.key + "-" + what + "-" + c + "-" + k + ".csv", peopleQuery(c, sex, prop, t.bornBefore));
      for (const [x, n] of rows(csv)) {
        const id = idOf(x);
        if (!/^Q\d+$/.test(id)) continue;
        const one = byId.get(id) || { f: 0, m: 0 };
        one[k] += Number(n) || 0;
        byId.set(id, one);
      }
    }
  const label = new Map<string, string>();
  const ids = [...byId.keys()].sort();
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    const csv = await ask(t.key + "-" + what + "-labels-" + i + ".csv", labelsQuery(part));
    for (const [x, name] of rows(csv)) label.set(idOf(x), String(name).trim());
  }
  const out = new Map<string, { f: number; m: number }>();
  for (const [id, c] of byId) {
    const name = label.get(id);
    if (!name || !goodName(name)) continue;
    const one = out.get(name) || { f: 0, m: 0 };
    one.f += c.f;
    one.m += c.m;
    out.set(name, one);
  }
  return out;
}

// Names split by sex: a name mostly held by one sex goes in that list, and
// one held by both in u. Most held first.
function bySex(count: Map<string, { f: number; m: number }>): { f: string[]; m: string[]; u: string[]; all: string[] } {
  const all = [...count.entries()].sort((a, b) => b[1].f + b[1].m - (a[1].f + a[1].m));
  const f: string[] = [];
  const m: string[] = [];
  const u: string[] = [];
  for (const [name, c] of all) {
    const share = c.f / (c.f + c.m);
    if (share >= 0.85) f.push(name);
    else if (share <= 0.15) m.push(name);
    else if (share >= 0.3 && share <= 0.7) u.push(name);
  }
  return { f: f.slice(0, PER_LIST), m: m.slice(0, PER_LIST), u: u.slice(0, 60), all: all.map((a) => a[0]) };
}

async function placesOf(t: Tradition): Promise<string[]> {
  const out: string[] = [];
  // The kingdoms in medieval_european have few places of their own in
  // Wikidata, so its places are those of the United Kingdom.
  for (const c of t.key === "medieval_european" ? ["Q145"] : t.countries) {
    const csv = await ask(t.key + "-places-" + c + ".csv", placesQuery(c, t));
    for (const r of rows(csv)) out.push(String(r[0]).trim());
  }
  // Spread over the countries, so one large one does not fill the list.
  const good = out.filter(goodPlace).filter((n, i, a) => a.indexOf(n) === i);
  return shuffle(good, t.key).slice(0, PLACES);
}

// The same order on every run, so writing the pool again changes nothing
// unless Wikidata did.
function shuffle<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const pool: Record<string, { f: string[]; m: string[]; u: string[]; ff: string[]; fm: string[]; places: string[] }> = {};
mkdirSync(CACHE, { recursive: true });

async function build(t: Tradition) {
  const given = bySex(await counted(t, "given", "P735"));
  // Family names by sex, where the tradition has a form for each. A form
  // held mostly by women is the form for women. Elsewhere, the two lists
  // are joined into one.
  const fam = bySex(await counted(t, "family", "P734"));
  const gendered = !!t.gendered && fam.f.length >= 30 && fam.m.length >= 30;
  pool[t.key] = {
    f: given.f,
    m: given.m,
    u: given.u,
    ff: gendered ? fam.f : fam.all.slice(0, PER_LIST),
    fm: gendered ? fam.m : [],
    places: await placesOf(t),
  };
  const p = pool[t.key];
  console.log(t.key + ": given " + p.f.length + "/" + p.m.length + "/" + p.u.length + ", family " + p.ff.length + "/" + p.fm.length + ", places " + p.places.length);
}

// Three traditions at a time. Wikidata allows a few queries at once from
// one address, and a large country takes most of a minute on its own.
const queue = TRADITIONS.slice();
await Promise.all([0, 1, 2].map(async () => {
  for (let t = queue.shift(); t; t = queue.shift()) await build(t);
}));
// In the order of TRADITIONS, whatever order they finished in.
const ordered: typeof pool = {};
for (const t of TRADITIONS) if (pool[t.key]) ordered[t.key] = pool[t.key];
writeFileSync(join(CACHE, "pool.json"), JSON.stringify(ordered, null, 1));
console.log("Wrote " + join(CACHE, "pool.json"));

// The pool, written into src/backend.ts between its two marks, one line per
// list, so a change to one list shows as a change to one line.
const SRC = join(ROOT, "src", "backend.ts");
const src = readFileSync(SRC, "utf8");
const start = src.indexOf("// NAME_POOL START");
const end = src.indexOf("// NAME_POOL END");
if (start < 0 || end < start) throw new Error("src/backend.ts has no NAME_POOL marks");
const head = src.slice(start, src.indexOf("const NAME_POOL", start));
const q = (list: string[]) => "'" + list.join("|").replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
let block = head + "const NAME_POOL: Record<string, { f: string; m: string; u: string; ff: string; fm: string; places: string }> = {\n";
for (const [key, p] of Object.entries(ordered)) {
  block += "  " + key + ": {\n";
  for (const k of ["f", "m", "u", "ff", "fm", "places"] as const) block += "    " + k + ": " + q(p[k]) + ",\n";
  block += "  },\n";
}
block += "};\n";
writeFileSync(SRC, src.slice(0, start) + block + src.slice(end));
console.log("Wrote the pool into src/backend.ts");
