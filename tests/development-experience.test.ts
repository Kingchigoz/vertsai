import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const page = read("app/app/development/page.tsx");
const start = read("app/app/development/new/page.tsx");
const actions = read("app/app/development/actions.ts");
const experience = read("components/app/DevelopmentExperience.tsx");
const boundary = read("components/app/DevelopmentBoundary.tsx");
const standing = read("components/app/DevelopmentStanding.tsx");
const provenance = read("components/app/DevelopmentProvenance.tsx");
const form = read("components/app/DevelopmentForm.tsx");
const rename = read("components/app/DevelopmentRename.tsx");
const close = read("components/app/DevelopmentClose.tsx");
const ended = read("components/app/DevelopmentRecentlyEnded.tsx");
const panel = read("components/app/CurrentDevelopmentPanel.tsx");
const home = read("app/app/page.tsx");

const PARTS = {
  page, start, experience, boundary, standing, provenance, form, rename, close, ended, panel,
} as const;

/** Prose is where these files argue with themselves. Assertions are about the markup. */
const markup = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/*
 * Phase 5B — the Development experience.
 *
 * Phase 5A decides what is true. This asserts the screens do not quietly decide anything
 * else: that they compute no figure of their own, hold no threshold, never put a number on
 * screen for a comparison the engine refused, and never grade a trader for one it allowed.
 *
 * It also asserts the product shape. Development is singular and authored — one subject, no
 * internal navigation, the trader's own words as the heading — and an unmeasured Development
 * is a first-class thing to be working on rather than a degraded one. A refactor that turned
 * this into a second Insights, or quietly gave the unmeasured case a consolation layout,
 * would pass a suite that only checked arithmetic.
 */

/* ──────────────────────────────────────────────────────────────── the route ───── */

describe("the route reads the record once, and only what it needs", () => {
  it("has exactly one call into the Phase 5A reader", () => {
    assert.equal(page.match(/readCurrentDevelopment\(/g)?.length, 1);
  });

  it("names no other Phase 5A entry point that would recompute anything", () => {
    for (const forbidden of [
      "captureBaseline",
      "buildBaseline",
      "readDevelopment(",
      "applyDevelopmentDelta",
      "rebuildDevelopmentCounters",
      "declareDevelopment",
    ]) {
      assert.equal(page.includes(forbidden), false, forbidden);
    }
  });

  /* The reading arrives with the record. A route that recomputed it could disagree with it. */
  it("passes the engine's own reading straight through", () => {
    assert.match(page, /activeView\(development, reading,/);
  });

  it("reads an account only for a Development restricted to one", () => {
    assert.match(page, /development\.scope\.kind === "account"\s*\?\s*await getAccount\(/);
    assert.equal(page.match(/getAccount\(/g)?.length, 1);
  });

  it("asks for the one finished record only when nothing is running", () => {
    const [, whenEmpty] = page.split("if (!current) {");
    assert.ok(whenEmpty.includes("readRecentlyEnded(user.uid)"));
    assert.equal(page.match(/readRecentlyEnded\(/g)?.length, 1);
    assert.match(whenEmpty, /Promise\.all/, "and asks for it alongside, not after");
  });

  it("does no polling and no client-side refetching", () => {
    for (const source of Object.values(PARTS)) {
      for (const forbidden of ["useEffect", "setInterval", "router.refresh"]) {
        assert.equal(source.includes(forbidden), false, forbidden);
      }
    }
  });

  it("refuses an unauthenticated request before it reads anything", () => {
    assert.match(page, /if \(!user\) redirect\("\/login\?next=%2Fapp%2Fdevelopment"\)/);
    assert.ok(
      page.indexOf('redirect("/login') < page.indexOf("readCurrentDevelopment(user.uid)"),
      "the redirect comes before the read, not merely before the import",
    );
  });
});

/* ──────────────────────────────────────────────────── one subject, one screen ───── */

describe("Development is not a second Insights", () => {
  /*
   * The structural difference, asserted rather than left to styling. Insights is plural and
   * navigable because a trader arrives with different questions; Development is one object
   * they return to. Chapters here would make it a document about a single subject.
   */
  it("has no internal navigation of any kind", () => {
    for (const forbidden of ["chapter", "Register", "tab", "searchParams.view", "ChapterId"]) {
      assert.equal(markup(experience).includes(forbidden), false, forbidden);
    }
  });

  /*
   * Its absence is the most legible half of the difference. An account picker would say this
   * page is scoped by the reader; the scope is chosen once, by the trader, and then frozen.
   */
  it("offers no account picker", () => {
    for (const source of [experience, boundary, standing, panel]) {
      assert.equal(source.includes("<select"), false);
      assert.equal(source.includes("AccountSelect"), false);
    }
  });

  it("makes the trader's own words the heading", () => {
    assert.match(markup(experience), /<h1[^>]*>\s*\{view\.header\.title\}/);
  });

  it("gives the heading room for anything they can type", () => {
    const heading = markup(experience).match(/<h1[\s\S]*?<\/h1>/)![0];
    assert.match(heading, /break-words/);
    assert.match(heading, /text-balance/);
  });
});

/* ─────────────────────────────────────────────────────────────── the figures ───── */

describe("what may appear on screen", () => {
  it("computes no rate, holds no threshold and reads no engine constant", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      const code = markup(source);
      assert.equal(/DEVELOPMENT_EVIDENCE/.test(code), false, name);
      assert.equal(/Math\.round\(.*100\)/.test(code), false, name);
      assert.equal(/hitsSince|reviewsSince|counters\./.test(code), false, name);
      assert.equal(/\* 100|\/ 100/.test(code), false, name);
    }
  });

  /* Null is "nothing was counted", which is a different and much weaker thing than none. */
  it("draws a missing figure as an em dash, never as a zero", () => {
    assert.match(markup(boundary), /side\?\.figure \?\? <span aria-hidden="true">—<\/span>/);
    assert.equal(markup(boundary).includes(">0%<"), false);
  });

  /* A rate without its denominator is a claim without its evidence. */
  it("always writes the counts beside the figure they came from", () => {
    assert.match(markup(boundary), /\{side \? side\.basis/);
  });

  it("names no money anywhere", () => {
    /*
     * Development's own surfaces, and the panel Home gives it. Home itself carries money in
     * regions this phase does not touch — the weekly figures are its business, not this one's.
     */
    for (const [name, source] of Object.entries(PARTS)) {
      assert.doesNotMatch(
        markup(source),
        /netPnl|grossPnl|currency|Currency|winRate|profitFactor|\bP&L\b|\$/,
        name,
      );
    }
  });

  /* A behavioural rate moving is not a fraction of a trader being finished. */
  it("offers no dial, no ring, no bar and no percentage of being complete", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      const code = markup(source);
      assert.equal(/FocusRing|<circle|strokeDasharray|progress|Gauge/.test(code), false, name);
    }
    assert.equal(existsSync(new URL("../components/app/FocusRing.tsx", import.meta.url)), false);
    assert.equal(home.includes("FocusRing"), false, "and Home no longer reaches for one");
  });

  it("passes no verdict on the trader", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      assert.doesNotMatch(
        markup(source),
        /Well done|Congratulations|You have improved|on track|Keep it up|streak|Nice work/i,
        name,
      );
    }
  });

  it("speaks no internal vocabulary", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      assert.doesNotMatch(
        markup(source),
        />[^<]*\b(generation|Firestore|veto|delta|baseline capture|rebuild)\b/i,
        name,
      );
    }
  });
});

/* ───────────────────────────────────────────────────── a refusal shows nothing ───── */

describe("what a refusal renders", () => {
  /*
   * Structural rather than careful. The union the component is handed carries no `since` when
   * the count is not trusted, so there is nothing on the object to render by mistake — the
   * same argument Phase 4B's findings make about a refused comparison.
   */
  it("renders a half only where the view supplies one", () => {
    assert.match(markup(experience), /view\.boundary\.before \|\| view\.boundary\.since/);
    assert.match(markup(boundary), /side\?\.figure/);
  });

  it("names its reason where a half is absent, rather than leaving a gap", () => {
    assert.match(markup(experience), /beforeNote=\{\s*view\.boundary\.before \? undefined :/);
    assert.match(markup(experience), /sinceNote=\{view\.boundary\.since \? undefined :/);
  });

  it("shows the working only where there is a frozen half to account for", () => {
    assert.match(markup(experience), /\{view\.provenance \? <DevelopmentProvenance/);
  });

  /*
   * A finding is not a reward and a refusal is not a penalty. The only thing the answered
   * case gets that a refused one does not is one extra line of arithmetic.
   */
  it("does not make the answered case louder than the refused one", () => {
    const code = markup(standing);
    assert.equal(/animate-|scale-|shadow/.test(code), false, "nothing moves or lifts");
    const accents = code.match(/text-accent/g) ?? [];
    assert.equal(accents.length, 1, "one accent line, for the separation and nothing else");
  });

  it("opens its working without JavaScript", () => {
    assert.match(markup(provenance), /<details/);
    assert.match(markup(provenance), /<summary/);
  });
});

/* ────────────────────────────────────────────────────── measured and not ───── */

describe("an unmeasured Development is not a lesser one", () => {
  /*
   * Same component, same heading, same position, same rule. Two layouts would have made one
   * of them the real page and the other the consolation.
   */
  it("renders through exactly the same component and heading", () => {
    assert.equal(page.match(/<DevelopmentActive/g)?.length, 1);
    assert.equal(experience.match(/export function DevelopmentActive/g)?.length, 1);
    assert.equal(markup(experience).includes("measure === null"), false, "no second layout");
  });

  /*
   * One of four is a choice; one of sixteen, alone at the top of a list nobody else is in,
   * is a way out. It is built by the same loop, through the same component, as the other
   * three — so it cannot drift into being styled as an opt-out.
   */
  it("offers not counting as one of four, built exactly like the rest", () => {
    const code = markup(form);
    assert.match(code, /\{choices\.map\(\(choice, index\) =>/);
    assert.equal(code.match(/name="watching"/g)?.length, 1, "one group, built once");
    assert.equal(/Skip|skip this|None of these|no measure/i.test(code), false);
  });

  /*
   * The browser owns which radio is chosen, so the form submits what the trader clicked even
   * with no JavaScript, and the chosen row is lit by :has(:checked) rather than by state.
   */
  it("lets the browser own the choice", () => {
    const code = markup(form);
    assert.match(code, /defaultChecked=\{choice\.value === "adherence"\}/);
    assert.equal(/checked=\{active\}|checked=\{watching/.test(code), false);
    assert.match(code, /has-checked:bg-surface/);
  });

  /* A select is labelable; nesting one inside another label is not valid HTML. */
  it("never nests one label inside another", () => {
    const code = markup(form);
    const outer = code.match(/<label[^>]*>[\s\S]*?<\/label>/g) ?? [];
    for (const block of outer) {
      assert.equal(block.match(/<label/g)?.length, 1, block.slice(0, 80));
    }
  });

  /* Four rows in one column, not sixteen boxes in a grid. */
  it("does not lay the answers out as a grid of equal boxes", () => {
    const fieldset = markup(form).slice(
      markup(form).indexOf("an offer to count"),
      markup(form).indexOf("where"),
    );
    assert.equal(/grid-cols/.test(fieldset), false, "a grid of boxes reads as multi-select");
  });

  /* A sentence has one subject, which settles the question without instructing anybody. */
  it("shows what will happen before it is chosen", () => {
    assert.match(markup(form), /\{consequence\}/);
    assert.match(form, /measureConsequence\(/);
    assert.match(markup(form), /aria-live="polite"/);
  });

  it("never asks the trader to understand what binds to what", () => {
    for (const forbidden of ["measure binding", "counter", "baseline", "scope kind", "adherence rate"]) {
      assert.equal(markup(form).toLowerCase().includes(forbidden.toLowerCase()), false, forbidden);
    }
  });
});

/* ──────────────────────────────────────────────────────────── the creation ───── */

describe("starting something", () => {
  /*
   * Decision A. A provisional figure shown before the commit is a number a trader remembers
   * and Vertsai then contradicts by one review, so the creation screen never reads a
   * baseline and never shows one.
   */
  it("reads no baseline and promises no number", () => {
    assert.equal(start.includes("captureBaseline"), false);
    assert.equal(markup(form).includes("%"), false, "no figure is shown before there is one");
    assert.match(markup(form), /Vertsai records what your reviews said beforehand/);
  });

  it("requires their words and nothing else", () => {
    const code = markup(form);
    assert.match(code, /name="title"[\s\S]*?required/);
    assert.equal(/name="measure"[^>]*required/.test(code), false);
  });

  it("caps the title at the domain's own limit rather than a number of its own", () => {
    assert.match(markup(form), /maxLength=\{MAX_DEVELOPMENT_TITLE\}/);
    assert.equal(/maxLength=\{\d+\}/.test(markup(form)), false);
  });

  it("offers every factor the domain allows, and never None", () => {
    assert.match(form, /factorChoices\(MEASURABLE_FACTORS\)/);
    assert.equal(form.includes("REVIEW_FACTORS"), false, "the unfiltered list is never reached for");
  });

  it("is trader-wide unless the trader says otherwise", () => {
    assert.match(markup(form), /useState<"all" \| "account">\("all"\)/);
    assert.match(markup(form), /Across all your trading/);
  });

  it("says what stays fixed, without a warning box", () => {
    const code = markup(form);
    assert.match(code, /stays fixed/);
    assert.equal(/⚠|Warning|Caution|irreversible/i.test(code), false);
  });

  it("never offers an account the trader does not have", () => {
    assert.match(start, /activeAccounts\(accounts\)/);
    assert.match(markup(form), /accounts\.map\(\(account\) => \(/);
  });

  it("sends a trader who already has one to the Development they have", () => {
    assert.match(start, /if \(current\) redirect\("\/app\/development"\)/);
  });
});

/* ───────────────────────────────────────────────────────────────── actions ───── */

describe("what the mutations will accept", () => {
  it("takes identity from the session and never from a body", () => {
    assert.match(actions, /const user = await getSessionUser\(\)/);
    assert.equal(/uid: string/.test(actions), false, "no action accepts a uid");
    assert.equal(actions.match(/requireUid\(\)/g)?.length, 4);
  });

  it("validates through the domain rather than deciding for itself", () => {
    assert.match(actions, /validateDevelopmentDraft\(/);
    assert.equal(actions.includes("MEASURABLE_FACTORS"), false);
    assert.equal(actions.includes("DEVELOPMENT_EVIDENCE"), false);
  });

  /*
   * `state` is a documented argument to closeDevelopment, so it is named here legitimately.
   * What must never be named is anything the counting is measured against — those are frozen
   * by the domain, and an action that could mention one could eventually send one.
   */
  it("never names a field the counting is measured against", () => {
    for (const forbidden of [
      "baseline", "counters", "startedAt", "generation", "hitsSince", "reviewsSince", "stale",
    ]) {
      assert.equal(markup(actions).includes(forbidden), false, forbidden);
    }
  });

  it("ends a Development with exactly the three things ending takes", () => {
    const call = markup(actions).match(/closeDevelopment\(uid, id, \{[\s\S]*?\}\)/)![0];
    assert.deepEqual(
      (call.match(/^\s*(\w+):/gm) ?? []).map((line) => line.trim().replace(":", "")),
      ["state", "closingNote", "expectedRevision"],
    );
  });

  /* Losing the single slot is not an error to show somebody. They already have one. */
  it("sends a losing start to the Development they already have", () => {
    assert.match(actions, /DevelopmentConflictError[\s\S]{0,200}redirect\("\/app\/development"\)/);
  });

  it("refreshes both surfaces that show a Development", () => {
    assert.equal(actions.match(/revalidatePath\("\/app\/development"\)/g)?.length, 6);
    assert.equal(actions.match(/revalidatePath\("\/app"\)/g)?.length, 3);
  });

  it("carries a revision on every edit, so a stale form cannot win", () => {
    assert.match(markup(rename), /name="revision"/);
    assert.match(markup(close), /name="revision"/);
    assert.match(actions, /expectedRevision: revision\(formData\)/);
  });

  it("exports nothing but async functions, as a server module must", () => {
    const exported = actions.match(/^export .*/gm) ?? [];
    assert.ok(exported.length > 0);
    for (const line of exported) assert.match(line, /^export async function/);
  });
});

/* ────────────────────────────────────────────────────── rename, close, ended ───── */

describe("changing and ending", () => {
  it("lets the words change and nothing the counting depends on", () => {
    const code = markup(rename);
    assert.match(code, /name="title"/);
    for (const forbidden of ['name="measure"', 'name="where"', 'name="accountId"', 'name="startedAt"']) {
      assert.equal(code.includes(forbidden), false, forbidden);
    }
    assert.match(code, /Only the words change/);
  });

  /*
   * Two bare buttons named an action without naming what it claimed, so the difference lived
   * only in the verb. Each ending now states what pressing it says about the work.
   */
  it("offers two endings, each saying what it claims", () => {
    const code = markup(close);
    assert.match(code, /value="completed"/);
    assert.match(code, /value="retired"/);
    assert.match(code, /calling it done/);
    assert.match(code, /without calling it done/);
    assert.match(code, /not a failure/);
    assert.doesNotMatch(code, /abandon|give up|failed to|quit/i);
  });

  it("keeps ending secondary, behind a disclosure, at the foot", () => {
    assert.match(markup(close), /<details/);
    assert.ok(
      markup(experience).indexOf("{ending}") > markup(experience).indexOf("<DevelopmentStanding"),
      "the evidence is met before the way to end it",
    );
  });

  it("says plainly that ending is final, without dressing it as destruction", () => {
    const code = markup(close).replace(/\s+/g, " ");
    assert.match(code, /cannot be restarted/);
    assert.match(code, /everything about it is kept/);
    assert.match(code, /begin the next thing whenever you are ready/);
    assert.equal(/destructive|permanently delete|cannot be undone/i.test(code), false);
  });

  /* The most useful fact after ending is that the next one can begin. It is now said. */
  it("tells a trader who has just ended one that the next can begin", () => {
    assert.match(markup(experience), /\{view\.justEnded\}/);
    assert.match(page, /emptyView\(firstPage\.trades\.length > 0, one\(params\.ended\) === "1"\)/);
  });

  it("carries what the ending meant, not only which button was pressed", () => {
    assert.match(markup(ended), /\{ended\.meaning\}/);
  });

  it("shows the one thing they last finished, and no figures from it", () => {
    const code = markup(ended);
    assert.match(code, /\{ended\.title\}/);
    assert.match(code, /\{ended\.ending\}/);
    assert.match(code, /\{ended\.endedOn\}/);
    for (const forbidden of ["before", "since", "percent", "figure", "basis", "boundary"]) {
      assert.equal(code.includes(forbidden), false, forbidden);
    }
  });

  it("does not turn the one finished record into a list", () => {
    for (const forbidden of ["listDevelopments", ".map(", "cursor", "pagination", "history"]) {
      assert.equal(markup(ended).includes(forbidden), false, forbidden);
    }
  });
});

/* ────────────────────────────────────────────────────────────────── on Home ───── */

describe("Home", () => {
  it("asks for the Development alongside what it already asked for", () => {
    assert.match(home, /readCurrentDevelopment\(user\.uid\),/);
    assert.equal(home.match(/Promise\.all/g)?.length, 1);
  });

  it("draws no instrument and no provenance", () => {
    for (const forbidden of ["DevelopmentBoundary", "DevelopmentProvenance", "DevelopmentStanding"]) {
      assert.equal(panel.includes(forbidden), false, forbidden);
      assert.equal(home.includes(forbidden), false, forbidden);
    }
  });

  it("promises no proposal Vertsai cannot yet make", () => {
    assert.doesNotMatch(markup(panel), /Vertsai will propose|we will suggest|recommend/i);
    assert.equal(
      home.includes("propose one thing worth working on"),
      false,
      "the old placeholder copy belonged to a later phase",
    );
  });

  it("leads with the trader's words, as the page does", () => {
    assert.ok(markup(panel).indexOf("{view.title}") < markup(panel).indexOf("{view.line}"));
  });
});

/* ────────────────────────────────────────────────────────── shape and access ───── */

describe("how it behaves at every width, and without a mouse", () => {
  it("reads temporally at every width: earlier first, later second", () => {
    const code = markup(boundary);
    assert.match(code, /sm:grid-cols-2/);
    assert.match(code, /border-t sm:border-t-0 sm:border-l/);
    assert.match(code, /<Half side=\{boundary\.before\}[\s\S]*<Half side=\{boundary\.since\}/);
  });

  it("depends on no wide canvas", () => {
    assert.match(experience, /max-w-\[72rem\]/);
    for (const [name, source] of Object.entries(PARTS)) {
      assert.equal(/min-w-\[\d{3,}px\]/.test(source), false, name);
      assert.equal(/overflow-x-scroll/.test(source), false, name);
    }
  });

  it("marks the instrument's region and hides its decoration", () => {
    assert.match(markup(experience), /aria-label="What your record says on each side/);
    assert.match(markup(standing), /<DotField/);
    assert.match(read("components/app/InsightsMarks.tsx"), /aria-hidden="true"/);
  });

  it("writes every count in words beside every mark", () => {
    assert.match(markup(standing), /\{standing\.have\} of \{standing\.needs\} reviews/);
  });

  it("labels every control it offers", () => {
    for (const [name, source] of Object.entries({ form, rename, close })) {
      const code = markup(source);
      for (const field of code.match(/id="[a-zA-Z-]+"/g) ?? []) {
        const id = field.slice(4, -1);
        assert.ok(
          code.includes(`htmlFor="${id}"`) || code.includes(`aria-label`),
          `${name}: ${id} has no label`,
        );
      }
    }
  });

  it("announces what changed without reading the page back", () => {
    assert.match(markup(experience), /role="status" aria-live="polite" className="sr-only"/);
    assert.match(page, /Started\. Vertsai has recorded/);
  });

  it("reports an error on the field it is about", () => {
    for (const [name, source] of Object.entries({ form, rename, close })) {
      assert.match(markup(source), /role="alert"/, name);
    }
    assert.match(markup(form), /aria-invalid=\{state\.errors\.title \? true : undefined\}/);
  });

  it("prefetches its own shell rather than stalling on a cold render", () => {
    const loading = read("app/app/development/loading.tsx");
    assert.match(loading, /role="status"/);
    assert.match(loading, /max-w-\[72rem\]/, "the same measure, so nothing jumps");
    assert.equal(loading.includes("<h1"), false, "the headline is the trader's, so it is not guessed at");
  });
});
