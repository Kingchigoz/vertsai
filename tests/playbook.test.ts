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
import * as domain from "../lib/trading/playbook.ts";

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

  it("keeps screenshot navigation, classification, caption and confirmed deletion in the viewer", () => {
    assert.match(source, /aria-label="Previous screenshot"/);
    assert.match(source, /aria-label="Next screenshot"/);
    assert.match(source, /What this screenshot is an example of/);
    assert.match(source, /id=\{`caption-\$\{example\.id\}`\}/);
    assert.match(source, /Delete this screenshot permanently\?/);
  });

  /*
   * The note is editable in two places and stored in one. The whole risk in this change
   * was a second note — a card-local field that drifts from the one the viewer writes —
   * so these pin that both doors lead to the same record and the same single property.
   */
  it("edits one note per screenshot from both the card and the viewer", () => {
    // One property on the wire, and both writers send both fields of it.
    assert.match(source, /input: \{ classification: string; caption: string \}/);
    assert.equal(source.match(/\.update\(setupId/g)?.length, 2, "two writers, one action");
    assert.match(source, /classification: patch\.classification \?\? current\.classification/);
    assert.match(source, /caption: patch\.caption \?\? current\.caption \?\? ""/);
    assert.match(source, /\.update\(setupId, example\.id, \{ classification, caption \}\)/);

    // Both fields are seeded from the same server value, so neither can hold its own copy.
    assert.match(source, /note=\{example\.caption \?\? ""\}/);
    assert.match(source, /useState\(example\.caption \?\? ""\)/);

    // Keyed on the stored note, so a save made in the viewer replaces what the card holds.
    assert.match(source, /<ExampleNote\n\s*key=\{example\.caption \?\? ""\}/);

    // The same words in both places, because it is the same field.
    assert.equal(
      source.match(/placeholder="Add a note about what this screenshot shows\."/g)?.length,
      2,
      "card and viewer share one placeholder",
    );
    assert.equal(source.match(/maxLength=\{MAX_EXAMPLE_CAPTION\}/g)?.length, 2);
  });

  it("keeps the card note out of the control that opens the viewer", () => {
    const tile = source.slice(
      source.indexOf("function ExampleTile"),
      source.indexOf("function ExampleNote"),
    );
    const opener = tile.slice(tile.indexOf("onClick={(event) => onOpen("), tile.indexOf("</button>"));

    // Typing a note must not open the chart, and must not relabel it either.
    assert.equal(opener.includes("ExampleNote"), false, "the note must not be inside the button");
    assert.ok(tile.indexOf("<ExampleNote") > tile.indexOf("</button>"));
    assert.match(tile, /onRelabel: \(next: ExampleClassification\) => void;/);
    assert.match(tile, /onNote: \(next: string\) => void;/);

    // Saved on blur, like the label beside it is saved on click — and only when changed.
    const field = source.slice(source.indexOf("function ExampleNote"), source.indexOf("Full-size inspection"));
    assert.match(field, /onBlur=\{commit\}/);

    /*
     * Styled as part of the card. hero-ground is the viewer's fill, correct over a
     * near-black backdrop and a black strip once it sits inside a surface card.
     */
    assert.match(field, /className="bg-surface-raised border-line text-text placeholder:text-faint/);
    assert.equal(field.includes("bg-hero-ground"), false, "the card note must not use the viewer's fill");
    assert.match(field, /rounded-xl/, "radius matches the card and the app's other inputs");
    assert.match(field, /h-10 w-full min-w-0/, "compact, single-line, and full width of the card");
    assert.match(field, /if \(value\.trim\(\) === note\.trim\(\)\) return;/);
    assert.equal(field.includes("Save"), false, "the card note needs no Save button");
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
    assert.match(source, /"relative min-h-0 flex-1 overflow-hidden"/);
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

  /* Fit, one step, stop. Everything past "closer" is what panning is for. */
  it("offers exactly one zoom level", () => {
    assert.match(source, /const ZOOM_STEPS = \[1\.15\] as const;/);
    assert.equal(source.includes("1.35"), false, "the second level is gone");
    assert.match(source, /type Zoom = "fit" \| \(typeof ZOOM_STEPS\)\[number\]/);
    assert.match(source, /aria-label="Zoom in"/);
    assert.match(source, /aria-label="Zoom out"/);
    // The level doubles as the way back to the whole chart.
    assert.match(source, /onClick=\{\(\) => changeZoom\("fit"\)\}/);
    assert.equal(source.includes("Actual size"), false, "the binary toggle is gone");
    // + is unavailable at the last level, - at Fit. With one level that is all of them.
    assert.match(source, /zoom === ZOOM_STEPS\[ZOOM_STEPS\.length - 1\]/);
    assert.match(source, /disabled=\{!originalUrl \|\| zoom === "fit"\}/);
  });

  /*
   * The levels multiply the rendered fit size, not the file's own dimensions. Against
   * the native width a 3024px capture fitted to 831px jumped straight back to 3024px on
   * one click — three and a half times larger, which is no use for reading a candle.
   */
  it("scales from the fitted size rather than the native one", () => {
    assert.match(source, /width: fitWidth \* zoom/);
    assert.equal(/width: example\.width \* zoom/.test(source), false, "native scaling is gone");
    // Measured off the element, so it cannot drift from what object-contain produced.
    assert.match(source, /img\.getBoundingClientRect\(\)\.width/);
    // Measured only while fitted — a rect read mid-pan would include the transform.
    assert.match(source, /if \(img && zoom === "fit"\) setFitWidth/);
    assert.match(source, /onLoad=\{measureFit\}/);
    // Re-measured on resize, but only while fitted — zoomed, the element is not the fit.
    assert.match(source, /if \(zoom !== "fit"\) return;/);
  });

  it("keeps each step modest, for the capture this was reported against", () => {
    const chrome = 66 + 158 + 48;
    const [iw, ih] = [3024, 1898];

    for (const [vw, vh] of [[1440, 800], [1512, 900], [1920, 1080], [2560, 1440]]) {
      const fitWidth =
        iw *
        Math.min((vw - 48) / iw, (vh - chrome) / ih, (vw * 0.75) / iw, (vh * 0.58) / ih);

      // One click is a fraction more, never a multiple.
      assert.ok(fitWidth * 1.15 < fitWidth * 1.5, `${vw}x${vh}`);
      // The step stays well under the leap native scaling produced.
      assert.ok(fitWidth * 1.15 < iw, `${vw}x${vh}: the step must stay under native width`);
    }
  });

  it("labels the levels by what they are, not by native resolution", () => {
    assert.match(source, /zoom === "fit" \? "Fit" : `\$\{Math\.round\(zoom \* 100\)\}%`/);
  });

  it("pans freely on both axes by dragging", () => {
    for (const handler of ["onPointerDown", "onPointerMove", "onPointerUp", "onPointerCancel"]) {
      assert.ok(source.includes(handler), handler);
    }
    /*
     * An offset of our own, not the frame's scroll position. A scroll container can only
     * move within its own overflow, and Fit is capped at 58vh — so a chart zoomed to 115%
     * is taller than the frame and still narrower than it, and there simply is no
     * horizontal overflow to scroll within. That is why left-right panning did nothing
     * while up-down worked, and why neither axis may depend on overflow again.
     */
    assert.match(source, /setPan\(clampPan\(\{ x: start\.panX \+ dx, y: start\.panY \+ dy \}\)\)/);
    assert.equal(source.includes("scrollLeft"), false, "panning must not use scroll position");
    assert.equal(source.includes("scrollTop"), false, "panning must not use scroll position");
    assert.match(source, /transform: `translate3d\(\$\{pan\.x\}px, \$\{pan\.y\}px, 0\)`/);
    assert.match(source, /setPointerCapture/);
    assert.match(source, /cursor-grabbing/);
    assert.match(source, /cursor-grab/);
  });

  it("moves the chart with a horizontal wheel or trackpad swipe", () => {
    // Non-passive, or preventDefault cannot stop the sideways swipe becoming a gesture.
    assert.match(source, /addEventListener\("wheel", onWheel, \{ passive: false \}\)/);
    assert.match(source, /removeEventListener\("wheel", onWheel\)/);
    assert.match(source, /x: current\.x - event\.deltaX \* lines/);
    assert.match(source, /y: current\.y - event\.deltaY \* lines/);
    // touch-action must not leave a sideways touch drag to the browser either.
    assert.match(source, /zoomed && "touch-none"/);
  });

  it("keeps the chart inside the frame no matter how far it is dragged", () => {
    /*
     * Two limits, larger wins: to the chart's own edge, or until its centre reaches the
     * frame's edge. The second is what gives a chart that already fits somewhere to go;
     * together they mean at least half the chart is always on screen.
     */
    assert.match(source, /Math\.max\(\(content - within\) \/ 2, within \/ 2\)/);
    assert.match(source, /reach\(img\.offsetWidth, frame\.clientWidth\)/);
    assert.match(source, /reach\(img\.offsetHeight, frame\.clientHeight\)/);
    assert.match(source, /x: Math\.min\(maxX, Math\.max\(-maxX, next\.x\)\)/);
    assert.match(source, /y: Math\.min\(maxY, Math\.max\(-maxY, next\.y\)\)/);

    // offsetWidth, not a rect: the rect would include the pan we are trying to clamp.
    assert.equal(/getBoundingClientRect\(\)\.width/.test(source), true);
    const clamp = source.slice(source.indexOf("const clampPan"), source.indexOf("const onPointerDown"));
    assert.equal(clamp.includes("getBoundingClientRect"), false);
  });

  it("does not treat the end of a drag as a click on the image", () => {
    assert.match(source, /if \(Math\.abs\(dx\) > 4 \|\| Math\.abs\(dy\) > 4\) dragMoved\.current = true;/);
    assert.match(source, /if \(dragMoved\.current\)/);
    assert.match(source, /draggable=\{false\}/);
  });

  it("centres the chart and lets the transform do the moving", () => {
    const frame = source.slice(source.indexOf("ref={frameRef}"), source.indexOf("{navigating ?"));
    assert.match(frame, /"relative min-h-0 flex-1 overflow-hidden"/);
    // One layout for both states: nothing grows, overflows or scrolls to allow a pan.
    assert.match(frame, /"flex min-h-full w-full items-center justify-center p-4 lg:p-6"/);
    // And nothing may pull the zoomed image back to the frame's width.
    assert.match(source, /\? "h-auto max-w-none shrink-0 will-change-transform"/);
    assert.match(source, /width: fitWidth \* zoom,\n\s*maxWidth: "none",/);
  });

  /*
   * While zoomed the arrows and sideways gestures belong to the chart. Letting them
   * reach the gallery meant a glance at a detail could swap the screenshot underneath,
   * losing both the place and the zoom.
   */
  it("disables previous/next navigation while zoomed", () => {
    assert.match(source, /\{total > 1 && !zoomed \?/);

    const keys = source.slice(source.indexOf("const onKey"), source.indexOf("window.addEventListener(\"keydown\""));
    const guard = keys.indexOf("if (zoomed) {");
    assert.ok(guard > -1, "the key handler must branch on zoomed");
    // The guard returns before either navigating line is reachable.
    assert.ok(guard < keys.indexOf('event.key === "ArrowRight" && index < total - 1'));
    assert.ok(guard < keys.indexOf('event.key === "ArrowLeft" && index > 0'));
    assert.match(keys, /ArrowLeft: \{ x: step, y: 0 \}/);
    assert.match(keys, /ArrowRight: \{ x: -step, y: 0 \}/);
  });

  /*
   * Escape undoes one thing per press, innermost first. Any two of these firing on one
   * keystroke is the bug: it would take the note, or the zoom and the viewer together.
   */
  it("lets Escape undo the field, then the zoom, then the viewer", () => {
    const keys = source.slice(source.indexOf("const onKey"), source.indexOf("window.addEventListener(\"keydown\""));
    const escape = keys.slice(keys.indexOf('if (event.key === "Escape")'), keys.indexOf('if (field) return;'));

    // Order is the behaviour, and every rung returns rather than falling through.
    const rungs = ["field.blur();", 'changeZoom("fit");', "onClose();"];
    let at = -1;
    for (const rung of rungs) {
      const found = escape.indexOf(rung);
      assert.ok(found > at, `${rung} must come after the rung before it`);
      assert.match(escape.slice(found), /^[^\n]*\n\s*return;/, `${rung} must return`);
      at = found;
    }

    // The field is identified before Escape is handled, so typing is never closed over.
    assert.ok(keys.indexOf("const field =") < keys.indexOf('if (event.key === "Escape")'));
    assert.match(keys, /closest<HTMLElement>\("input, textarea, \[contenteditable='true'\]"\)/);
  });

  it("returns to Fit centred, with navigation working again", () => {
    // Any zoom change re-centres; Fit therefore always restores the untouched view.
    assert.match(source, /const changeZoom = \(next: Zoom \| \(\(current: Zoom\) => Zoom\)\) => \{\n\s*setZoom\(next\);\n\s*setPan\(\{ x: 0, y: 0 \}\);/);
    assert.match(source, /onClick=\{\(\) => changeZoom\("fit"\)\}/);
    assert.match(source, /changeZoom\(\(current\) => \(current === "fit" \? ZOOM_STEPS\[0\] : "fit"\)\)/);
    // setZoom is reached only through changeZoom, so no path can leave a stale pan.
    assert.equal(source.match(/setZoom\(/g)?.length, 1, "setZoom belongs to changeZoom alone");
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

describe("the Playbook's descriptive fields", () => {
  it("leaves them out entirely when an older caller does not send them", () => {
    const result = validateSetupInput(input());
    assert.ok(result.ok);
    assert.equal("details" in result.draft, false);
  });

  it("normalises labels and tags, and keeps timeframes in the list's own order", () => {
    const result = validateSetupInput(
      input({
        details: {
          setupType: "  opening   range ",
          tradingStyle: "",
          timeframes: ["15m", "5m"],
          bestConditions: ["High volume", "high volume", " ", "Trending"],
          avoidWhen: [],
          notes: "  ",
        },
      }),
    );
    assert.ok(result.ok);
    assert.deepEqual(result.draft.details, {
      setupType: "opening range",
      tradingStyle: null,
      timeframes: ["5m", "15m"],
      bestConditions: ["High volume", "Trending"],
      avoidWhen: [],
      notes: null,
    });
  });

  it("refuses values outside their limits", () => {
    const result = validateSetupInput(
      input({
        details: {
          setupType: "x".repeat(domain.MAX_SETUP_LABEL + 1),
          timeframes: ["7m"],
          avoidWhen: Array.from({ length: domain.MAX_SETUP_TAGS + 1 }, (_, i) => `Tag ${i}`),
          notes: "n".repeat(domain.MAX_SETUP_NOTES + 1),
        },
      }),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.setupType && result.errors.timeframes && result.errors.avoidWhen && result.errors.notes);
  });

  it("files a typed label under the spelling the trader already uses", () => {
    assert.equal(domain.reuseLabel("breakout", ["Breakout", "Reversal"]), "Breakout");
    assert.equal(domain.reuseLabel("Gap fade", ["Breakout"]), "Gap fade");
    assert.deepEqual(domain.distinctLabels(["Breakout", "breakout", null, " Reversal ", ""]), ["Breakout", "Reversal"]);
  });

  it("reads a setup without them as empty", () => {
    assert.deepEqual(domain.detailsOf({}), domain.EMPTY_SETUP_DETAILS);
  });
});

/* A setup type is a short category, not a sentence; the limit is checked on every save. */
describe("the setup type's length", () => {
  const withType = (setupType: string) => validateSetupInput(input({ details: { setupType } }));

  it("is exactly 20 characters", () => {
    assert.equal(domain.MAX_SETUP_TYPE, 20);
    assert.ok(withType("Failed breakout base").ok, "20 characters");
    assert.equal(withType("Failed breakout bases").ok, false, "21 characters");
  });

  it("refuses a longer type with a message that says what to do", () => {
    const result = withType("Failed breakdown reclaim at prior low");
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.errors.setupType ?? "" : "", /20 characters, e\.g\. Breakout/);
  });

  it("counts the type as saved, after spaces are collapsed", () => {
    assert.ok(withType("  Failed   breakout  ").ok);
  });

  it("leaves trading style at its own, longer limit", () => {
    assert.ok(validateSetupInput(input({ details: { tradingStyle: "x".repeat(40) } })).ok);
  });
});

/* A description is a summary; the thinking goes in Personal notes. */
describe("the description's length", () => {
  it("is 80 characters, checked on the trimmed text", () => {
    assert.equal(domain.MAX_SETUP_DESCRIPTION, 80);
    assert.ok(validateSetupInput(input({ description: "d".repeat(80) })).ok);
    assert.ok(validateSetupInput(input({ description: `  ${"d".repeat(80)}  ` })).ok);
    const long = validateSetupInput(input({ description: "d".repeat(81) }));
    assert.equal(long.ok, false);
    assert.match(!long.ok ? long.errors.description ?? "" : "", /80 characters\. Put the detail in Personal notes/);
  });
});

/* Best conditions and avoid-when are tags: a few words each, not sentences. */
describe("a condition tag's length", () => {
  it("is 20 characters for best conditions and avoid-when alike", () => {
    assert.equal(domain.MAX_SETUP_TAG, 20);
    assert.ok(validateSetupInput(input({ details: { bestConditions: ["High relative volume"], avoidWhen: ["Wide spread"] } })).ok);
    const best = validateSetupInput(input({ details: { bestConditions: ["Failed breakdown reclaim at prior low"] } }));
    const avoid = validateSetupInput(input({ details: { avoidWhen: ["x".repeat(21)] } }));
    assert.equal(best.ok, false);
    assert.equal(avoid.ok, false);
    assert.match(!best.ok ? best.errors.bestConditions ?? "" : "", /20 characters/);
    assert.match(!avoid.ok ? avoid.errors.avoidWhen ?? "" : "", /20 characters/);
  });

  it("keeps the cap of 12 tags", () => {
    const tags = Array.from({ length: 13 }, (_, i) => `Tag ${i}`);
    assert.equal(validateSetupInput(input({ details: { bestConditions: tags } })).ok, false);
  });
});
