import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { COACHES, COACH_IDS, coachById, readCoachId } from "../lib/coach.ts";

describe("the coach catalogue", () => {
  it("offers exactly the two coaches the artwork was made for", () => {
    assert.deepEqual([...COACH_IDS], ["male", "female"]);
    assert.equal(COACHES.length, 2);
  });

  /*
   * Each card is a finished piece of artwork with the name lettered into it. The name and
   * tagline are recorded anyway because a picture cannot be read aloud — they are what a
   * screen reader announces — and every coach must carry both or someone using one is told
   * nothing about what they are choosing between.
   */
  it("gives every coach a name, a line and an image that can be described", () => {
    for (const coach of COACHES) {
      assert.ok(coach.name.length > 0, `${coach.id} has a name`);
      assert.ok(coach.tagline.length > 0, `${coach.id} has a tagline`);
      assert.match(coach.art, /^\/brand\/coach-(male|female)\.png$/);
      assert.ok(coach.alt.includes(coach.name), `${coach.id}'s alt text names it`);
      assert.ok(coach.alt.length > coach.name.length, `${coach.id}'s alt text says more than the name`);
    }
  });

  it("points each coach at its own artwork", () => {
    assert.equal(COACHES.find((c) => c.id === "male")!.art, "/brand/coach-male.png");
    assert.equal(COACHES.find((c) => c.id === "female")!.art, "/brand/coach-female.png");
  });
});

describe("reading a coach back", () => {
  it("accepts the ids it issued", () => {
    assert.equal(readCoachId("male"), "male");
    assert.equal(readCoachId("female"), "female");
  });

  /*
   * A mistyped link must not hand someone a coach they did not pick. Every bad input opens
   * the screen with nothing selected, which is where it starts anyway — there is no default
   * coach and no falling back to the first one.
   */
  it("returns nothing rather than guessing", () => {
    for (const bad of ["", "MALE", "other", "male ", undefined, null, 1, ["male"], {}]) {
      assert.equal(readCoachId(bad), null, `${JSON.stringify(bad)} selects nobody`);
    }
  });

  it("resolves an id to its coach, and nothing to nothing", () => {
    assert.equal(coachById("female")!.name, "Female Coach");
    assert.equal(coachById(null), null);
  });
});

/* ── the screen ───────────────────────────────────────────────────────────────── */

const chooser = readFileSync(new URL("../components/app/CoachChooser.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/app/ai-coach/page.tsx", import.meta.url), "utf8");

describe("choosing a coach", () => {
  /*
   * One choice from two. Native radios give arrow-key movement, a group a screen reader
   * announces as a group, and correct keyboard behaviour — none of which a pair of divs with
   * click handlers gets without being rebuilt badly.
   */
  it("is a real radio group, not two clickable boxes", () => {
    assert.match(chooser, /<fieldset/);
    assert.match(chooser, /type="radio"/);
    assert.match(chooser, /name="coach"/);
    assert.doesNotMatch(chooser, /<div[^>]*onClick/, "the cards are labels, not handlers on a div");
  });

  it("names each card for anyone who cannot see it", () => {
    assert.match(chooser, /alt=\{coach\.alt\}/);
    assert.match(chooser, /sr-only/);
  });

  /* The artwork already letters the name; drawing it again would say everything twice. */
  it("does not redraw the name the artwork already carries", () => {
    const visible = chooser.replace(/className="sr-only"[\s\S]{0,120}?<\/span>/g, "");
    assert.doesNotMatch(visible, /\{coach\.name\}/, "the name is announced, not printed over the card");
  });

  /* Nobody continues without having chosen, and nobody chooses two. */
  it("cannot continue with nobody chosen", () => {
    assert.match(chooser, /disabled=\{chosen === null\}/);
    assert.match(chooser, /chosen === null[\s\S]{0,80}cursor-not-allowed/);
  });

  it("carries the choice forward in the address, and stores nothing", () => {
    assert.match(chooser, /router\.push\(`\/app\/ai-coach\?coach=\$\{chosen\}`\)/);
    assert.doesNotMatch(chooser, /localStorage|document\.cookie|fetch\(/, "nothing is persisted yet");
  });

  /* The page reads that choice back through the validator, never straight off the query. */
  it("reads an incoming coach through the same validation", () => {
    assert.match(page, /readCoachId\(query\.coach\)/);
    assert.match(page, /initial=\{chosen\}/);
  });
});

/* ── fitting the screen ───────────────────────────────────────────────────────── */

/*
 * These exist because the cards once vanished completely, and nothing caught it.
 *
 * The page was told to take the viewport's height from `lg` up, but the two-column grid
 * that gives it a row to measure against only exists from `xl`. In the band between them
 * the cards' row and the reference column's row were both sized by their content, so
 * `h-full` asked a track for a height that was itself waiting on this answer. Chrome
 * bottomed the circular reference out at two pixels, `overflow-hidden` swallowed the rest,
 * and the page rendered with its primary content at 0×0 — while every element was present,
 * every image loaded, and nothing scrolled. Bounding boxes could not tell it from correct.
 */
describe("fitting the choice into one screen", () => {
  const files = { page, chooser };
  const breakpoint = page.match(/\b([a-z]{2}):grid-cols-/)?.[1];

  it("lays the two columns out at a breakpoint we can name", () => {
    assert.ok(breakpoint, "the page declares the breakpoint its two columns begin at");
  });

  /*
   * The rule the regression broke: a percentage height may not begin before the layout
   * that gives it something to be a percentage of.
   *
   * Only rules that unambiguously resolve a height are checked. `flex-1` is deliberately
   * left out, because its axis depends on its container's direction — across the card row
   * it distributes width, and `sm:flex-1` there is correct. The one place it does size a
   * height is asserted separately below.
   */
  it("starts every height rule at that same breakpoint, never earlier", () => {
    for (const [name, source] of Object.entries(files)) {
      const prefixed = [...source.matchAll(/\b([a-z]{2}):(h-full|h-dvh|max-h-|min-h-)/g)];
      assert.ok(prefixed.length > 0, `${name} sizes itself by height`);
      for (const [whole, prefix] of prefixed) {
        assert.equal(prefix, breakpoint, `${name}: "${whole}" must not start before ${breakpoint}:`);
      }
    }
  });

  /* The column that hands the cards the leftover height — the same rule, on the one axis. */
  it("divides the column's height at that breakpoint too", () => {
    const fieldset = chooser.match(/<fieldset className="[^"]*"/)?.[0] ?? "";
    assert.match(fieldset, new RegExp(`\\b${breakpoint}:flex-1`), `the cards take the slack from ${breakpoint} up`);
    assert.doesNotMatch(fieldset, /\blg:flex-1/, "and not from a breakpoint with no height to divide");
  });

  /* A track that sizes itself by its content cannot answer "how tall are you?" first. */
  it("gives the row holding the cards a height of its own", () => {
    assert.match(page, new RegExp(`\\b${breakpoint}:grid-rows-\\[minmax\\(0,1fr\\)\\]`));
  });

  /*
   * The floor is the part that makes the failure impossible rather than merely fixed. Even
   * if some future height resolves to nothing, the card still occupies the page.
   */
  it("gives the card a floor, so it is never a thumbnail and never nothing", () => {
    const card = chooser.match(/"[^"]*aspect-\[454\/525\][^"]*"[\s\S]{0,200}/)?.[0] ?? "";
    assert.match(card + chooser, /\bxl:min-h-\[\d/, "the card carries a minimum height");
  });

  /*
   * Clipping is what turned a layout fault into a blank page. If the arithmetic ever fails
   * again the page must overflow somewhere reachable instead of hiding the choice.
   */
  it("never clips the choice away", () => {
    const root = page.match(/<div className="relative [^"]*(?:h-dvh)[^"]*"/)?.[0] ?? "";
    assert.doesNotMatch(root, /overflow-hidden/, "the page that takes the viewport must not clip it");
  });
});
