import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { COACHES, COACH_ART_SIZE, COACH_IDS, coachById, readCoachId } from "../lib/coach.ts";

describe("the coach catalogue", () => {
  it("offers exactly the two coaches the artwork was made for", () => {
    assert.deepEqual([...COACH_IDS], ["male", "female"]);
    assert.equal(COACHES.length, 2);
  });

  /*
   * The ids are the identity and never change: they are what every trader's preference
   * stores. Theo and Nora are presentation, looked up by id, so either could be renamed
   * without touching anyone's data.
   */
  it("keeps a stable id apart from the name it is shown by", () => {
    assert.equal(coachById("male")!.displayName, "Theo");
    assert.equal(coachById("female")!.displayName, "Nora");
    for (const coach of COACHES) assert.notEqual(coach.id, coach.displayName.toLowerCase());
  });

  /*
   * Each card is finished artwork with the name and tagline lettered into it. They are
   * recorded anyway because a picture cannot be read aloud: they are what a screen reader
   * announces.
   */
  it("gives every coach a name, a line and an image that can be described", () => {
    for (const coach of COACHES) {
      assert.ok(coach.displayName.length > 0, `${coach.id} has a name`);
      assert.ok(coach.tagline.length > 0, `${coach.id} has a tagline`);
      assert.match(coach.art, /^\/brand\/coach-(theo|nora)\.png$/);
      assert.ok(coach.alt.includes(coach.displayName), `${coach.id}'s alt text names it`);
      assert.ok(coach.alt.length > coach.displayName.length, `${coach.id}'s alt text says more than the name`);
      assert.doesNotMatch(coach.alt, /Male Coach|Female Coach|\u2014/);
    }
  });

  it("keeps the taglines lettered into the artwork", () => {
    assert.equal(coachById("male")!.tagline, "Supportive. Strategic. Motivating.");
    assert.equal(coachById("female")!.tagline, "Insightful. Encouraging. Focused.");
  });

  it("points each coach at its own artwork, at the artwork's own proportions", () => {
    assert.equal(coachById("male")!.art, "/brand/coach-theo.png");
    assert.equal(coachById("female")!.art, "/brand/coach-nora.png");
    assert.deepEqual({ ...COACH_ART_SIZE }, { width: 1145, height: 1374 });
    for (const coach of COACHES) {
      const png = readFileSync(new URL(`../public${coach.art}`, import.meta.url));
      assert.equal(png.readUInt32BE(16), COACH_ART_SIZE.width, `${coach.art} width`);
      assert.equal(png.readUInt32BE(20), COACH_ART_SIZE.height, `${coach.art} height`);
    }
  });

  /* The portrait is a framing of the card, so it must frame a point inside the artwork. */
  it("frames each portrait inside its artwork", () => {
    for (const coach of COACHES) {
      const { x, y, zoom } = coach.portrait;
      assert.ok(x > 0 && x < 1 && y > 0 && y < 1, `${coach.id} frames a point on the card`);
      assert.ok(zoom >= 1 && zoom <= 4, `${coach.id} magnifies modestly`);
    }
  });
});

describe("reading a coach back", () => {
  it("accepts the ids it issued", () => {
    assert.equal(readCoachId("male"), "male");
    assert.equal(readCoachId("female"), "female");
  });

  /*
   * A mistyped value must not hand someone a coach they did not pick. Every bad input opens
   * the screen with nothing selected: there is no default coach.
   */
  it("returns nothing rather than guessing", () => {
    for (const bad of ["", "MALE", "other", "male ", "theo", "Theo", undefined, null, 1, ["male"], {}]) {
      assert.equal(readCoachId(bad), null, `${JSON.stringify(bad)} selects nobody`);
    }
  });

  it("resolves an id to its coach, and nothing to nothing", () => {
    assert.equal(coachById("female")!.displayName, "Nora");
    assert.equal(coachById(null), null);
  });
});

/* ── the screen ───────────────────────────────────────────────────────────────── */

const chooser = readFileSync(new URL("../components/app/CoachChooser.tsx", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/app/ai-coach/choose/page.tsx", import.meta.url), "utf8");
/* The choice's composition, shared by choosing (/choose) and changing (/coach). */
const page = readFileSync(new URL("../components/app/coach/CoachChoiceScreen.tsx", import.meta.url), "utf8");

describe("choosing a coach", () => {
  /*
   * One choice from two. Native radios give arrow-key movement, a group a screen reader
   * announces as a group, and correct keyboard behaviour.
   */
  it("is a real radio group, not two clickable boxes", () => {
    assert.match(chooser, /<fieldset/);
    assert.match(chooser, /type="radio"/);
    assert.match(chooser, /name="coach"/);
    assert.doesNotMatch(chooser, /<div[^>]*onClick/, "the cards are labels, not handlers on a div");
  });

  it("names each card for anyone who cannot see it, and says which is chosen", () => {
    assert.match(chooser, /alt=\{coach\.alt\}/);
    assert.match(chooser, /sr-only/);
    assert.match(chooser, /aria-live="polite"[\s\S]{0,80}\$\{name\} selected\./);
  });

  /* The artwork already letters the name; drawing it again over the card would say it twice. */
  it("does not redraw the name the artwork already carries", () => {
    const visible = chooser.replace(/className="sr-only"[\s\S]{0,120}?<\/span>/g, "");
    assert.doesNotMatch(visible, /\{coach\.displayName\}/, "the name is announced, not printed over the card");
  });

  it("uses the Theo and Nora artwork, never the old cards", () => {
    assert.match(chooser, /import coachTheo from "@\/public\/brand\/coach-theo\.png"/);
    assert.match(chooser, /import coachNora from "@\/public\/brand\/coach-nora\.png"/);
    assert.doesNotMatch(chooser + page, /coach-male|coach-female|Male Coach|Female Coach/);
  });

  /* Nobody continues without having chosen, and nobody chooses two. */
  it("cannot continue with nobody chosen, or twice while saving", () => {
    assert.match(chooser, /disabled=\{chosen === null \|\| pending\}/);
    assert.match(chooser, /chosen === null \|\| pending[\s\S]{0,80}cursor-not-allowed/);
  });

  it("saves the choice through the server, and names the coach on the way in", () => {
    assert.match(chooser, /useActionState<StageFormState, FormData>\(chooseCoachAction/);
    assert.match(chooser, /<form action=\{formAction\}/);
    assert.match(chooser, /`Continue with \$\{name\}`/);
    assert.doesNotMatch(chooser, /localStorage|document\.cookie|fetch\(|router\.push/);
  });

  /* The stored coach wins; an incoming link is read through the validator, never trusted. */
  it("reads the coach back from the trader's preference first", () => {
    assert.match(route, /const chosen = profile\.coachId \?\? readCoachId\(query\.coach\);/);
    assert.match(page, /<CoachChooser initial=\{chosen\} mode=\{mode\} briefPresentation=\{briefPresentation\} \/>/);
  });

  /*
   * Nothing on the screen may promise what the product does not do yet: there is no
   * coaching available around the clock, and no coach section in Settings.
   */
  it("promises nothing that does not exist yet", () => {
    for (const source of [route, page, chooser]) {
      assert.doesNotMatch(source, /24\/7|anytime in settings|Ask questions anytime|Learn from your trades|personalized guidance/i);
    }
    assert.match(chooser, /You can switch coach later, from your coaching brief\./);
  });

  it("keeps the phone's Continue in reach, without covering anything", () => {
    assert.match(chooser, /sticky bottom-0[^"]*sm:static/);
    assert.match(chooser, /env\(safe-area-inset-bottom\)/);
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
