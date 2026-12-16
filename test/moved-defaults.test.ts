// The line that tells somebody a default moved under them is only as honest as
// the table behind it. A row whose old value is also the value it has now tells
// every reader their setting changed when nothing did, and a row naming a key
// that no longer exists tells nobody anything while still taking up the line.
//
// Both go unnoticed on screen, because the line reads perfectly well either way.
// Auto Retry carries the same check against its own table.
import { expect, test, describe } from "bun:test";
import { __testing } from "../src/frontend";

const { CONFIG, MOVED_DEFAULTS, LIMIT_FIELDS, FILLER_FIELDS, COST_FIELDS, SAMPLER_FIELDS, JUDGE_FIELDS, NAMES_FIELDS, PROTECT_NOTE_FIELD } = __testing as any;

describe("the defaults said to have moved", () => {
  test("there is a table to check, or this proves nothing", () => {
    expect(Array.isArray(MOVED_DEFAULTS)).toBe(true);
  });

  test("each row names a setting that exists", () => {
    for (const m of MOVED_DEFAULTS) expect(Object.keys(CONFIG)).toContain(m.key);
  });

  test("and an old value that is not the one it has now", () => {
    // A row that matched the current value would put the line in front of
    // everybody, including a fresh install, and offer them the number they are
    // already on.
    for (const m of MOVED_DEFAULTS) expect(CONFIG[m.key]).not.toBe(m.was);
  });

  test("the label is the one on the row it points at", () => {
    // Sent to somebody hunting for the setting the line is about. A label
    // written out by hand drifts from the panel the first time the row is
    // renamed, and the reader is then looking for something that is not there.
    // The swipe selector's row is built by hand under its switch, and takes
    // its label from SWIPE_LABEL.
    const { SWIPE_LABEL } = __testing as any;
    const labels = [...LIMIT_FIELDS, ...FILLER_FIELDS, ...COST_FIELDS, ...SAMPLER_FIELDS, ...JUDGE_FIELDS, ...NAMES_FIELDS, PROTECT_NOTE_FIELD].map((f: any) =>
      String(f.label || ""),
    ).concat([SWIPE_LABEL]);
    for (const m of MOVED_DEFAULTS)
      expect(labels.some((l: string) => l === m.label || l.indexOf(m.label) === 0)).toBe(true);
  });

  test("and each row says what changed and why", () => {
    for (const m of MOVED_DEFAULTS) {
      expect(String(m.why || "").length).toBeGreaterThan(20);
      expect(String(m.label || "").length).toBeGreaterThan(0);
    }
  });

  test("every moved setting can still leave the panel", () => {
    // A row offering a new value for a setting nothing exports would hand
    // somebody a number that does not travel with the rest of their setup.
    const { PARTS } = __testing as any;
    const carried = new Set<string>();
    for (const p of PARTS) for (const k of p.keys) carried.add(k);
    for (const m of MOVED_DEFAULTS) expect(carried.has(m.key)).toBe(true);
  });

  test("a row that only matters with another setting names one that exists", () => {
    // The line is kept from somebody the setting does nothing for. A condition
    // naming a setting that is not there would hide the line from everybody.
    for (const m of MOVED_DEFAULTS) if (m.needs) expect(Object.keys(CONFIG)).toContain(m.needs.key);
  });
});
