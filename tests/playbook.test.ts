import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  EXAMPLE_CLASSIFICATIONS,
  MAX_EXAMPLE_CAPTION,
  MAX_RULES_PER_SECTION,
  MAX_RULE_TEXT,
  MAX_SETUP_DESCRIPTION,
  MAX_SETUP_NAME,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTIONS,
  addRule,
  checkCaption,
  countRules,
  describeSetup,
  editRule,
  emptyRules,
  hasAnyRule,
  isExampleClassification,
  isRuleId,
  isSetupDirection,
  isSetupStatus,
  moveItem,
  moveRule,
  pickCoverExample,
  removeRule,
  validateSetupInput,
  type SetupInput,
} from "../lib/trading/playbook.ts";

/**
 * What a setup is, decided without a database.
 *
 * The rules a trader writes are the product's future evidence, so the things guarded
 * here are the ones that would quietly ruin that: a rule losing its identity when its
 * wording changes, a section silently collapsing into text, a blank row becoming a rule.
 */
function input(overrides: Partial<SetupInput> = {}): SetupInput {
  return {
    name: "Main Pattern",
    market: "stocks",
    direction: "short",
    description: "",
    rules: {},
    ...overrides,
  };
}

const texts = (rules: { text: string }[]) => rules.map((rule) => rule.text);

describe("the shape of a setup", () => {
  it("names the sections in the order a trade happens", () => {
    assert.deepEqual([...RULE_SECTIONS], [
      "conditions",
      "entry",
      "invalidation",
      "risk",
      "management",
      "exit",
    ]);
  });

  /*
   * Risk sits immediately after invalidation because the two are one decision: where
   * the idea is wrong is what decides what the position may cost.
   */
  it("puts risk between invalidation and management", () => {
    const order = [...RULE_SECTIONS];
    assert.equal(order.indexOf("risk"), order.indexOf("invalidation") + 1);
    assert.equal(order.indexOf("risk"), order.indexOf("management") - 1);
  });

  it("asks the risk section its own question", () => {
    const spec = RULE_SECTION_SPECS.risk;
    assert.equal(spec.label, "Risk / Position Size");
    assert.equal(spec.helper, "How much are you willing to risk, and what determines your size?");
    assert.equal(spec.addLabel, "Add risk rule");
  });

  /*
   * Conditions and Entry stay separate deliberately: a setup can be on the screen long
   * before anything permits a trade, and merging them would lose the most common way a
   * trader gets hurt.
   */
  it("asks a different question in each section", () => {
    const helpers = RULE_SECTIONS.map((section) => RULE_SECTION_SPECS[section].helper);
    assert.equal(new Set(helpers).size, helpers.length);
    for (const helper of helpers) assert.ok(helper.length > 10);
  });

  it("lets a setup describe both directions, unlike a trade", () => {
    assert.deepEqual([...SETUP_DIRECTIONS], ["long", "short", "both"]);
    assert.equal(isSetupDirection("both"), true);
    for (const value of ["Long", "", null, 1, "flat"]) {
      assert.equal(isSetupDirection(value), false, String(value));
    }
  });

  it("is either active or archived, and nothing else", () => {
    assert.equal(isSetupStatus("active"), true);
    assert.equal(isSetupStatus("archived"), true);
    for (const value of ["deleted", "", null]) assert.equal(isSetupStatus(value), false);
  });

  it("identifies itself with the market's own label", () => {
    assert.equal(describeSetup({ market: "stocks", direction: "short" }), "Stocks · Short");
    assert.equal(describeSetup({ market: "cfds", direction: "both" }), "CFDs · Both");
  });

  it("counts rules across every section", () => {
    const rules = emptyRules();
    assert.equal(countRules(rules), 0);
    assert.equal(hasAnyRule(rules), false);

    rules.conditions.push({ id: "a", text: "one" }, { id: "b", text: "two" });
    rules.exit.push({ id: "c", text: "three" });
    assert.equal(countRules(rules), 3);
    assert.equal(hasAnyRule(rules), true);
  });
});

describe("editing a rule list", () => {
  const list = () => [
    { id: "a", text: "first" },
    { id: "b", text: "second" },
    { id: "c", text: "third" },
  ];

  it("adds to the end", () => {
    assert.deepEqual(texts(addRule(list(), { id: "d", text: "fourth" })), [
      "first",
      "second",
      "third",
      "fourth",
    ]);
  });

  /* The point of storing an id: rewording is not replacing. */
  it("rewords a rule without changing which rule it is", () => {
    const edited = editRule(list(), "b", "second, clarified");
    assert.equal(edited[1].id, "b");
    assert.equal(edited[1].text, "second, clarified");
  });

  it("removes one and leaves the rest", () => {
    assert.deepEqual(texts(removeRule(list(), "b")), ["first", "third"]);
  });

  it("moves a rule up and down", () => {
    assert.deepEqual(texts(moveRule(list(), "c", -1)), ["first", "third", "second"]);
    assert.deepEqual(texts(moveRule(list(), "a", 1)), ["second", "first", "third"]);
  });

  it("clamps at the ends rather than refusing", () => {
    assert.deepEqual(texts(moveRule(list(), "a", -1)), ["first", "second", "third"]);
    assert.deepEqual(texts(moveRule(list(), "c", 1)), ["first", "second", "third"]);
    assert.deepEqual(texts(moveRule(list(), "a", 99)), ["second", "third", "first"]);
  });

  it("ignores a rule that is not there", () => {
    assert.deepEqual(texts(moveRule(list(), "missing", 1)), ["first", "second", "third"]);
  });

  it("never mutates what it was given", () => {
    const original = list();
    addRule(original, { id: "d", text: "x" });
    editRule(original, "a", "changed");
    removeRule(original, "a");
    moveRule(original, "a", 1);
    assert.deepEqual(texts(original), ["first", "second", "third"]);
  });

  /* The form reorders local drafts with their own keys, through the same function. */
  it("moves any kind of item by index", () => {
    assert.deepEqual(moveItem(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
    assert.deepEqual(moveItem(["a", "b", "c"], 2, -2), ["c", "a", "b"]);
    assert.deepEqual(moveItem(["a", "b", "c"], -1, 1), ["a", "b", "c"]);
    assert.deepEqual(moveItem(["a", "b", "c"], 9, -1), ["a", "b", "c"]);
  });
});

describe("validating a submitted setup", () => {
  it("accepts the minimum a setup needs", () => {
    const result = validateSetupInput(input());
    assert.ok(result.ok);
    assert.equal(result.draft.name, "Main Pattern");
    assert.equal(result.draft.market, "stocks");
    assert.equal(result.draft.direction, "short");
    assert.equal(result.draft.description, null);
  });

  it("requires a name, a market and a direction", () => {
    assert.deepEqual(
      Object.keys(
        (validateSetupInput(input({ name: "  ", market: "gold", direction: "sideways" })) as {
          errors: Record<string, string>;
        }).errors,
      ).sort(),
      ["direction", "market", "name"],
    );
  });

  it("trims what it keeps", () => {
    const result = validateSetupInput(input({ name: "  Gap Fade  ", description: "  notes  " }));
    assert.ok(result.ok);
    assert.equal(result.draft.name, "Gap Fade");
    assert.equal(result.draft.description, "notes");
  });

  it("refuses a name or description past its limit", () => {
    assert.equal(validateSetupInput(input({ name: "x".repeat(MAX_SETUP_NAME + 1) })).ok, false);
    assert.equal(
      validateSetupInput(input({ description: "x".repeat(MAX_SETUP_DESCRIPTION + 1) })).ok,
      false,
    );
  });

  it("keeps each rule as its own item, in order", () => {
    const result = validateSetupInput(
      input({
        rules: {
          conditions: [
            { id: "", text: "Extended move" },
            { id: "", text: "Weakness at resistance" },
            { id: "", text: "Volume confirmation" },
          ],
        },
      }),
    );

    assert.ok(result.ok);
    assert.deepEqual(texts(result.draft.rules.conditions), [
      "Extended move",
      "Weakness at resistance",
      "Volume confirmation",
    ]);
    assert.equal(result.draft.rules.entry.length, 0);
  });

  /* A trader who pressed "add" and thought better of it has not made a mistake. */
  it("drops blank rows instead of reporting them", () => {
    const result = validateSetupInput(
      input({
        rules: {
          entry: [
            { id: "", text: "Wait for confirmation" },
            { id: "", text: "   " },
            { id: "", text: "" },
          ],
        },
      }),
    );

    assert.ok(result.ok);
    assert.deepEqual(texts(result.draft.rules.entry), ["Wait for confirmation"]);
  });

  it("carries an existing rule's id through, and blanks a new one's", () => {
    const result = validateSetupInput(
      input({
        rules: {
          exit: [
            { id: "11111111-1111-4111-8111-111111111111", text: "Cover into the flush" },
            { id: "", text: "Take partial at target" },
          ],
        },
      }),
    );

    assert.ok(result.ok);
    assert.equal(result.draft.rules.exit[0].id, "11111111-1111-4111-8111-111111111111");
    assert.equal(result.draft.rules.exit[1].id, "");
  });

  it("refuses an id that could be anything other than an id", () => {
    const result = validateSetupInput(
      input({ rules: { exit: [{ id: "../../etc", text: "Cover" }] } }),
    );
    assert.ok(result.ok);
    // Not trusted, so it is treated as a new rule for the repository to name.
    assert.equal(result.draft.rules.exit[0].id, "");
  });

  it("refuses a rule past its length", () => {
    const result = validateSetupInput(
      input({ rules: { entry: [{ id: "", text: "x".repeat(MAX_RULE_TEXT + 1) }] } }),
    );
    assert.equal(result.ok, false);
  });

  it("caps how many rules one section holds", () => {
    const many = Array.from({ length: MAX_RULES_PER_SECTION + 5 }, (_, i) => ({
      id: "",
      text: `rule ${i}`,
    }));
    const result = validateSetupInput(input({ rules: { management: many } }));
    assert.equal(result.ok, false);
  });

  it("ignores a section name it does not recognise", () => {
    const result = validateSetupInput(
      input({ rules: { nonsense: [{ id: "", text: "should not appear" }] } }),
    );
    assert.ok(result.ok);
    assert.equal(countRules(result.draft.rules), 0);
  });

  it("keeps risk rules as separate items, like every other section", () => {
    const result = validateSetupInput(
      input({
        rules: {
          risk: [
            { id: "", text: "Risk a fixed percentage per trade" },
            { id: "", text: "Half size outside the first hour" },
            { id: "", text: "Never add to a losing position" },
          ],
        },
      }),
    );

    assert.ok(result.ok);
    assert.equal(result.draft.rules.risk.length, 3);
    assert.deepEqual(texts(result.draft.rules.risk), [
      "Risk a fixed percentage per trade",
      "Half size outside the first hour",
      "Never add to a losing position",
    ]);
  });

  it("counts risk rules toward the setup's total", () => {
    const result = validateSetupInput(
      input({
        rules: {
          conditions: [{ id: "", text: "Extended move" }],
          risk: [{ id: "", text: "Fixed percentage" }],
        },
      }),
    );
    assert.ok(result.ok);
    assert.equal(countRules(result.draft.rules), 2);
  });

  it("applies the same limits to risk rules", () => {
    assert.equal(
      validateSetupInput(
        input({ rules: { risk: [{ id: "", text: "x".repeat(MAX_RULE_TEXT + 1) }] } }),
      ).ok,
      false,
    );
    const many = Array.from({ length: MAX_RULES_PER_SECTION + 1 }, (_, i) => ({
      id: "",
      text: `risk ${i}`,
    }));
    assert.equal(validateSetupInput(input({ rules: { risk: many } })).ok, false);
  });

  it("drops blank risk rows, and keeps an existing risk rule's id", () => {
    const result = validateSetupInput(
      input({
        rules: {
          risk: [
            { id: "22222222-2222-4222-8222-222222222222", text: "Fixed percentage" },
            { id: "", text: "   " },
          ],
        },
      }),
    );
    assert.ok(result.ok);
    assert.equal(result.draft.rules.risk.length, 1);
    assert.equal(result.draft.rules.risk[0].id, "22222222-2222-4222-8222-222222222222");
  });

  it("survives rules being absent entirely", () => {
    const result = validateSetupInput(input({ rules: {} }));
    assert.ok(result.ok);
    assert.equal(countRules(result.draft.rules), 0);
  });
});

describe("rule identity", () => {
  it("accepts the id shapes crypto and Firestore produce", () => {
    for (const id of ["aBc123", "550e8400-e29b-41d4-a716-446655440000", "_-Xy9"]) {
      assert.equal(isRuleId(id), true, id);
    }
  });

  it("refuses anything that could escape a reference", () => {
    for (const id of ["..", "a/b", "", "x".repeat(65), null, 42, {}]) {
      assert.equal(isRuleId(id), false, String(id));
    }
  });
});

describe("what an example is an example of", () => {
  /*
   * The second value is the argument the whole product rests on: a setup that lost
   * money was not necessarily a bad setup.
   */
  it("offers exactly two classifications, one of which is a losing trade", () => {
    assert.deepEqual([...EXAMPLE_CLASSIFICATIONS], ["textbook", "valid-didnt-work"]);
    assert.equal(isExampleClassification("valid-didnt-work"), true);
  });

  it("refuses a classification it does not know", () => {
    for (const value of ["good", "bad", "", null, 1]) {
      assert.equal(isExampleClassification(value), false, String(value));
    }
  });

  it("keeps a caption, trimmed", () => {
    const result = checkCaption("  Perfect confirmation after failed reclaim.  ");
    assert.ok(result.ok);
    assert.equal(result.caption, "Perfect confirmation after failed reclaim.");
  });

  it("treats an emptied caption as no caption", () => {
    for (const value of ["", "   ", null, undefined]) {
      const result = checkCaption(value);
      assert.ok(result.ok);
      assert.equal(result.caption, null, String(value));
    }
  });

  it("refuses a caption past its limit, and anything that is not text", () => {
    assert.equal(checkCaption("x".repeat(MAX_EXAMPLE_CAPTION + 1)).ok, false);
    assert.equal(checkCaption(42).ok, false);
    assert.equal(checkCaption({}).ok, false);
  });
});


describe("the chart that represents a setup in a list", () => {
  const example = (id: string, classification: "textbook" | "valid-didnt-work") => ({
    id,
    classification,
  });

  /* A library is scanned to recognise something; the clearest instance does that. */
  it("prefers a textbook example", () => {
    const cover = pickCoverExample([
      example("a", "valid-didnt-work"),
      example("b", "textbook"),
      example("c", "textbook"),
    ]);
    assert.equal(cover?.id, "b");
  });

  it("takes the first textbook one, not any later one", () => {
    const cover = pickCoverExample([example("a", "textbook"), example("b", "textbook")]);
    assert.equal(cover?.id, "a");
  });

  /*
   * A setup whose only charts lost is still a setup worth recognising — and saying so
   * is the point of keeping that classification at all.
   */
  it("falls back to the first example when none is textbook", () => {
    const cover = pickCoverExample([
      example("a", "valid-didnt-work"),
      example("b", "valid-didnt-work"),
    ]);
    assert.equal(cover?.id, "a");
  });

  it("has nothing to show for a setup with no examples", () => {
    assert.equal(pickCoverExample([]), null);
  });

  it("does not disturb the list it was given", () => {
    const examples = [example("a", "valid-didnt-work"), example("b", "textbook")];
    pickCoverExample(examples);
    assert.deepEqual(examples.map((e) => e.id), ["a", "b"]);
  });
});

describe("the setup example viewer", () => {
  const source = readFileSync(
    new URL("../components/app/SetupExamples.tsx", import.meta.url),
    "utf8",
  );

  it("owns opening state per example instead of sharing one gallery busy flag", () => {
    assert.match(source, /busy=\{openingId === example\.id\}/);
    assert.match(source, /setOpeningId\(target\.id\)/);
    assert.doesNotMatch(source, /busy=\{opening\}/);
  });

  it("reuses a still-valid original URL and deduplicates an in-flight signature", () => {
    assert.match(source, /cached\.usableUntil > Date\.now\(\)/);
    assert.match(source, /signingOriginals\.current\.get\(exampleId\)/);
    assert.match(source, /ORIGINAL_URL_CACHE_MS/);
  });

  it("keeps chart navigation, classification, caption and confirmed deletion in the viewer", () => {
    assert.match(source, /aria-label="Previous chart"/);
    assert.match(source, /aria-label="Next chart"/);
    assert.match(source, /What this chart is an example of/);
    assert.match(source, /id=\{`caption-\$\{example\.id\}`\}/);
    assert.match(source, /Delete this example permanently\?/);
  });

  /*
   * Fit must use the frame it is in. An absolute ceiling was tried and produced the
   * opposite fault — a chart marooned in black on a large display — so restraint comes
   * from the zoom levels instead, and Fit simply fills what the column leaves it.
   */
  it("fits the chart responsively, not to a fixed box", () => {
    assert.match(source, /max-h-full max-w-full cursor-zoom-in object-contain/);
    assert.match(source, /lg:max-h-\[58vh\] lg:max-w-\[75vw\]/);
    // A fixed pixel ceiling left a chart marooned in black on a large display.
    assert.equal(/lg:max-h-\[min\(/.test(source), false, "no fixed pixel ceiling on Fit");
    assert.equal(/lg:max-w-\[min\(/.test(source), false, "no fixed pixel ceiling on Fit");
    // The frame is the flex column's only growing row, so its height is what is left.
    assert.match(source, /"relative min-h-0 flex-1 touch-pan-x touch-pan-y"/);
  });

  /*
   * The arithmetic that a bare viewport cap keeps failing. The frame is already the
   * viewport minus the header, the controls and the padding, so a cap above that share
   * changes nothing — which is what happened at 68vh, and would happen again at 70vh.
   */
  it("uses a Fit cap that actually binds at every common desktop height", () => {
    const chrome = 66 + 158 + 48; // header + controls + the wrapper's lg padding
    for (const viewport of [800, 900, 1080, 1440]) {
      const room = viewport - chrome;
      assert.ok(viewport * 0.58 < room, `${viewport}px: 58vh must sit under the ${room}px frame`);
      // The value it superficially looks like it should be does not bind on a laptop.
      if (viewport <= 900) {
        assert.ok(viewport * 0.7 >= room, `${viewport}px: 70vh would be a no-op`);
      }
    }
  });

  it("leaves the chart visibly short of the frame, with margin around it", () => {
    const chrome = 66 + 158 + 48;
    for (const [vw, vh] of [[1440, 800], [1512, 900], [1920, 1080], [2560, 1440]]) {
      const height = Math.min(vh - chrome, vh * 0.58);
      assert.ok(height / vh <= 0.58, `${vw}x${vh}: Fit must stay an overview`);
      assert.ok(height / vh >= 0.5, `${vw}x${vh}: Fit must not shrink to a thumbnail`);
    }
  });

  /* Fit -> 100 -> 125 -> 150 -> 175 -> 200, not fit-or-nothing. */
  it("steps through intermediate zoom levels", () => {
    assert.match(source, /const ZOOM_STEPS = \[1, 1\.25, 1\.5, 1\.75, 2\] as const;/);
    assert.match(source, /type Zoom = "fit" \| \(typeof ZOOM_STEPS\)\[number\]/);
    assert.match(source, /aria-label="Zoom in"/);
    assert.match(source, /aria-label="Zoom out"/);
    // The level doubles as the way back to the whole chart.
    assert.match(source, /onClick=\{\(\) => setZoom\("fit"\)\}/);
    assert.equal(source.includes("Actual size"), false, "the binary toggle is gone");
  });

  it("pans by dragging once the chart is larger than the frame", () => {
    for (const handler of ["onPointerDown", "onPointerMove", "onPointerUp", "onPointerCancel"]) {
      assert.ok(source.includes(handler), handler);
    }
    // Scroll position, so the wheel, the trackpad and the drag all move one thing.
    assert.match(source, /frame\.scrollLeft = start\.left - dx;/);
    assert.match(source, /frame\.scrollTop = start\.top - dy;/);
    assert.match(source, /setPointerCapture/);
    assert.match(source, /cursor-grabbing/);
    assert.match(source, /cursor-grab/);
  });

  it("does not treat the end of a drag as a click on the image", () => {
    assert.match(source, /if \(Math\.abs\(dx\) > 4 \|\| Math\.abs\(dy\) > 4\) dragMoved\.current = true;/);
    assert.match(source, /if \(dragMoved\.current\)/);
    assert.match(source, /draggable=\{false\}/);
  });

  it("scrolls only once the chart exceeds the frame", () => {
    assert.match(source, /zoomed \? "overflow-auto" : "overflow-hidden"/);
    // Pinned top-left when larger, so panning starts from a corner rather than a middle.
    assert.match(source, /zoomed \? "items-start justify-start" : "items-center justify-center"/);
  });

  /* Zooming must not move or destroy the surrounding controls. */
  it("keeps the header and controls outside the scrolling frame", () => {
    const frame = source.slice(source.indexOf("ref={scrollRef}"), source.indexOf("{navigating ?"));
    for (const control of ["Delete", "aria-label=\"Close\"", "caption-", "EXAMPLE_CLASSIFICATIONS"]) {
      assert.equal(frame.includes(control), false, `${control} must sit outside the frame`);
    }
  });

  /* Switching example remounts the viewer, so zoom and pan reset to Fit. */
  it("returns to Fit when another chart is opened", () => {
    assert.match(source, /key=\{openExample\.id\}/);
    assert.match(source, /useState<Zoom>\("fit"\)/);
  });

  /* One chart opens at a time; the rest must not show a spinner. */
  it("shows the opening state only on the chart being opened", () => {
    assert.match(source, /busy=\{openingId === example\.id\}/);
  });
});
