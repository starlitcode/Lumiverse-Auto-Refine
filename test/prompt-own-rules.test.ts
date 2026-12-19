// The built-in prompts tell the model to cut filler words and stock phrases.
// A prompt that uses them itself teaches them, since a model copies the words
// it is given. The parts that name them on purpose are left out: the Dead
// Weight block, which lists the words, and the list lines of Instant
// Penalties.
import { describe, test, expect } from "bun:test";
import { join } from "node:path";

const { __testing } = await import(join(import.meta.dir, "..", "dist", "frontend.js"));
const prompts: any[] = __testing.BUILT_IN_PROMPTS;

// Dead Weight's own words, with "actually", "basically" and "literally",
// which do the same. "Almost" is left out: "the almost-right word" names a
// kind of typo.
const FILLER = ["just", "really", "very", "actually", "basically", "literally", "simply", "merely", "truly", "utterly", "somehow", "suddenly", "slightly", "practically", "visibly"];
// Stock phrases the prompts have been caught using.
const STOCK = ["doing the work", "hit hard", "in a new coat", "earning the space", "all over the place", "red pen", "a million times", "into the ground"];

function ownText(): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  for (const p of prompts)
    for (const b of p.blocks) {
      if (b.id === "words") continue;
      const lines = String(b.text).split("\n").filter((l) => !(b.id === "cut" && l.startsWith("- ")));
      out.push({ where: p.name + " / " + b.name, text: lines.join("\n") });
    }
  return out;
}

describe("the built-in prompts follow their own rules", () => {
  test("the prompts were read", () => {
    expect(prompts.length).toBe(4);
    expect(ownText().length).toBeGreaterThan(40);
  });
  test("no filler word the prompts tell the model to cut", () => {
    const found: string[] = [];
    for (const { where, text } of ownText())
      for (const w of FILLER) if (new RegExp("\\b" + w + "\\b", "i").test(text)) found.push(where + ": " + w);
    expect(found).toEqual([]);
  });
  test("no stock phrase", () => {
    const found: string[] = [];
    for (const { where, text } of ownText()) for (const s of STOCK) if (text.toLowerCase().includes(s)) found.push(where + ": " + s);
    expect(found).toEqual([]);
  });
});
