import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const page = read("app/app/insights/page.tsx");
const experience = read("components/app/InsightsExperience.tsx");
const loading = read("app/app/insights/loading.tsx");
const register = read("components/app/InsightsRegister.tsx");
const finding = read("components/app/InsightsFinding.tsx");
const marks = read("components/app/InsightsMarks.tsx");
const setups = read("components/app/InsightsSetups.tsx");
const months = read("components/app/InsightsMonths.tsx");
const select = read("components/app/InsightsAccountSelect.tsx");

const PARTS = { page, experience, register, finding, marks, setups, months } as const;

/** Prose is where these files argue with themselves. Assertions are about the markup. */
const markup = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/*
 * Phase 4B — the Insights page.
 *
 * Phase 4A decides what is true. This asserts the page does not quietly decide anything else:
 * that it reads the evidence once, computes no figure of its own, cannot reach past the
 * account it was asked about, and never puts an outcome on screen for a comparison the engine
 * threw out.
 *
 * It also asserts the product shape. Insights is chaptered because a trader arrives with
 * different questions on different days, every chapter is an address so it can be shared and
 * reversed, and exactly one chapter is allowed to make a claim. A refactor that collapsed
 * that into a single scroll, or let a census chapter start concluding things, would pass a
 * suite that only checked arithmetic.
 */

describe("the page reads the evidence once, and only what it needs", () => {
  it("has exactly one call into the Phase 4A repository", () => {
    assert.equal(page.match(/readInsightFacts\(/g)?.length, 1);
  });

  it("names no other insights entry point", () => {
    for (const forbidden of ["insightsCacheKey", "buildInsightFacts", "loadInsightFacts"]) {
      assert.equal(page.includes(forbidden), false, forbidden);
    }
  });

  /* The ceiling is operational. A caller that could raise it has removed the bound. */
  it("never passes a trade limit from the query string", () => {
    assert.equal(page.includes("maxTrades"), false);
    assert.match(page, /readInsightFacts\(user\.uid, \{ accountId: account\.id \}\)/);
  });

  /*
   * The playbook exists only to turn setup ids into names, so it is read only when the room
   * that shows names is the one open. Four chapters out of five never pay for it.
   */
  it("reads the playbook only for the chapter that needs a name", () => {
    assert.match(page, /open\.id === "setups" && facts\.setups\.length > 0\s*\?\s*new Map\(\(await listSetups\(user\.uid\)\)/);
    assert.equal(page.match(/listSetups\(/g)?.length, 1);
    assert.equal(page.includes("Promise.all"), false, "nothing else is fetched");
  });

  it("does no polling and no client-side refetching", () => {
    for (const forbidden of ["useEffect", "setInterval", "router.refresh", "revalidate"]) {
      assert.equal(page.includes(forbidden), false, forbidden);
    }
  });
});

describe("the account it is about", () => {
  it("resolves the requested account rather than fetching it", () => {
    assert.match(page, /resolveInsightsAccount\(accounts, one\(params\.account\)\)/);
    assert.equal(page.includes("getAccount("), false);
  });

  it("reads no evidence at all until an account is settled", () => {
    const body = page.slice(page.indexOf("export default async function InsightsPage"));
    assert.ok(body.indexOf("resolveInsightsAccount") < body.indexOf("readInsightFacts"));
    assert.ok(body.indexOf("if (!account)") < body.indexOf("readInsightFacts"));
  });

  /* Falling through to an archived account strands a trader on evidence the picker does
     not list, and skips the intentional no-accounts page. */
  it("takes the resolver's answer without a second fallback", () => {
    const line = page
      .slice(page.indexOf("const account = resolveInsightsAccount"))
      .split("\n")[0];
    assert.doesNotMatch(line, /\?\?/);
  });

  it("offers only active accounts in the picker", () => {
    assert.match(page, /const active = activeAccounts\(accounts\)/);
    assert.match(page, /accounts=\{active\}/);
  });

  /* Every query value is taken as a single string, so an array cannot reach a resolver. */
  it("reads one value per query parameter and never an array", () => {
    assert.match(page, /const one = \(value: string \| string\[\] \| undefined\) =>\s*\n?\s*typeof value === "string" \? value : ""/);
    for (const param of ["params.account", "params.view", "params.setup"]) {
      assert.match(page, new RegExp(`one\\(${param.replace(".", "\\.")}\\)`), param);
    }
  });

  /* A GET form: the account is an address, so Back, refresh and bookmarks all work. */
  it("carries the account in the URL rather than in client state", () => {
    assert.match(select, /method="get"/);
    assert.match(select, /name="account"/);
    /* The one screen it submits to, stated once and not configurable. */
    assert.match(select, /action="\/app\/insights"/);
    assert.match(select, /name="view" value=\{view\}/, "account changes keep the open peer");
    assert.match(experience, /view=\{open\.id\}/);
    assert.match(select, /key=\{selectedId\}/, "Back/Forward remounts the visible account");
    assert.match(select, /defaultValue=\{selectedId\}/);
    assert.equal(select.includes("value={selectedId}"), false);
    assert.equal(select.includes("useState"), false);
    assert.equal(select.includes("router.replace"), false);
  });

  it("still works without JavaScript, and labels itself visibly", () => {
    assert.match(select, /<noscript>/);
    assert.match(select, /<label htmlFor="account"/);
  });

  /* The one placement that was asked for by name and must not drift. */
  it("keeps the picker at the top right of the masthead", () => {
    const masthead = experience.slice(experience.indexOf("function Masthead"), experience.indexOf("function Room"));
    assert.match(masthead, /sm:items-start sm:justify-between/);
    assert.match(masthead, /shrink-0 sm:text-right/);
    assert.ok(
      masthead.indexOf("<h1") < masthead.indexOf("<InsightsAccountSelect"),
      "title first in source, picker to its right",
    );
  });
});

/* ──────────────────────────────────────────────────────────── chapters ───── */

describe("Insights is a place with rooms", () => {
  /*
   * A trader arrives with one of three questions — has anything changed, how am I actually
   * trading, which setups do I really run — and a page that answers all of them at once
   * answers none of them well.
   */
  it("renders exactly one room, chosen by the evidence layer", () => {
    assert.match(experience, /const all = chapters\(facts\)/);
    assert.match(experience, /const open = resolveChapter\(view, all\)/);
    for (const id of ["worth", "trading", "setups", "noticed", "record"]) {
      assert.match(experience, new RegExp(`chapter\\.id === "${id}" \\?`), id);
    }
  });

  /*
   * Every chapter is an address: openable in a tab, bookmarkable, sendable to a coach,
   * reversible with Back, and working with no JavaScript. Client-side tabs holding the same
   * state could claim none of that.
   */
  it("addresses every chapter rather than toggling it", () => {
    assert.match(register, /import Link from "next\/link"/);
    assert.match(register, /href=\{href\(chapter\.id\)\}/);
    assert.match(experience, /const next = new URLSearchParams\(\{ account: account\.id, view: chapter \}\)/);
    for (const forbidden of ["useState", "onClick", '"use client"']) {
      assert.equal(register.includes(forbidden), false, forbidden);
    }
  });

  it("keeps the account on every address it builds", () => {
    const address = experience.slice(
      experience.indexOf("const address ="),
      experience.indexOf("return (\n    <Shell>"),
    );
    assert.match(address, /account: account\.id/);
    assert.match(address, /if \(selected\) next\.set\("setup", selected\)/);
    assert.match(address, /`\/app\/insights\?\$\{next\.toString\(\)\}`/);
  });

  /* Five peers on one line: a trader moving between them is moving between rooms of one
     house, and promoting one would decide for them which question they arrived with. */
  it("keeps the five chapters peers on a single row", () => {
    assert.match(register, /grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5/);
    assert.equal(markup(register).includes("Look closer"), false);
    assert.equal(markup(register).match(/<ul/g)?.length, 1, "one list, not two tiers");
  });

  /*
   * The register is the navigation and the summary in one object, so the common visit —
   * "anything new?" — costs a glance rather than five clicks.
   */
  it("carries every chapter's live figure in the navigation itself", () => {
    assert.match(register, /\{chapter\.figure\}/);
    assert.match(register, /\{chapter\.name\}/);
    assert.match(register, /FILL\[chapter\.fullness\]/);
    assert.match(register, /aria-current=\{selected \? "page" : undefined\}/);
    assert.match(register, /aria-label="Insights chapters"/);
  });

  /* A word in this position would be a grade on the trader. The mark is not a word. */
  it("marks fullness without grading it", () => {
    /* Class names carry line-strong and the like; only rendered text is under test. */
    const words = markup(register).replace(/className=\{?[^}]*\}?|"[a-z0-9:/\[\]\-. ]+"/g, "");
    assert.doesNotMatch(words, /\b(good|bad|strong|weak|healthy|excellent|poor)\b/i);
    assert.match(register, /FILL: Record<Fullness, string>/, "fullness is drawn, never named");
    assert.equal(markup(register).includes("primary"), false);
  });

  it("names the room and its standing before its contents", () => {
    const room = experience.slice(experience.indexOf("function Room("), experience.indexOf("function Unstarted"));
    assert.match(room, /\{chapter\.name\}/);
    assert.match(room, /\{chapter\.about\}/);
    assert.match(room, /aria-labelledby="room"/);
    assert.ok(room.indexOf("chapter.about") < room.indexOf('chapter.id === "worth"'));
  });

  /* A room with nothing in it says what it is for and what fills it — never "no data". */
  it("gives every empty room a reason to exist and a way forward", () => {
    assert.equal(experience.match(/<Unstarted/g)?.length, 5);
    assert.equal(/no insights|no data|nothing found|unable to|error|failed/i.test(markup(experience)), false);
  });
});

describe("what the page may not claim", () => {
  it("computes no rate, total or threshold", () => {
    const body = experience.slice(experience.indexOf("function Room("));
    assert.doesNotMatch(body, /\/\s*(quality|facts|window)\./);
    assert.doesNotMatch(body, /reduce\(|Math\.round|Math\.max|Math\.min|Math\.sqrt/);
    assert.equal(body.includes("EVIDENCE"), false);
  });

  /* Nor may a component. Every share on screen came from the engine's own rate(). */
  it("divides nothing in any component that draws", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      if (name === "months") continue; /* the census divides, and is asserted below */
      assert.doesNotMatch(markup(source), /\/\s*(side|segment|row|tally|chapter)\./, name);
      assert.equal(source.includes("EVIDENCE"), false, `${name} must not restate a threshold`);
    }
    assert.match(months, /period\.trades \/ shape\.peak/, "and the census, against its own peak");
    assert.match(marks, /segment\.share\.value \?\? 0/, "the band receives a share, never counts");
  });

  it("renders money only inside a finding that earned it", () => {
    assert.equal(experience.includes("formatMoney"), false);
    assert.equal(experience.includes("formatPnl"), false);
    assert.match(finding, /\{side\.money\}/);
    for (const [name, source] of Object.entries(PARTS)) {
      if (name === "finding") continue;
      assert.doesNotMatch(markup(source), /\{[^}]*\.money\}/, `${name} rendered a money figure`);
    }
  });

  it("never grades a comparison the engine refused", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      assert.equal(source.includes("insufficient"), false, name);
      assert.equal(source.includes(".vetoes"), false, name);
    }
  });

  /*
   * The four money refusals are told apart in the evidence layer and arrive already phrased.
   * A page that branched on the reason again would eventually flatten them.
   */
  it("leaves the four money refusals to the layer that distinguishes them", () => {
    assert.equal(experience.includes("moneyRefusal"), false);
    assert.equal(experience.includes("money.reason"), false);
    assert.match(finding, /question\.tone === "fault"/, "a fault still reads differently");
  });

  /* Exactly one chapter makes claims. The rest are a census and must stay one. */
  it("keeps the claim in one room and the census in the others", () => {
    assert.equal(experience.match(/<InsightsFinding/g)?.length, 1);
    const census = experience.slice(experience.indexOf("function Trading("));
    for (const claim of ["tierLabel", "tier", "separation", "statement", "<InsightsFinding"]) {
      assert.equal(census.includes(claim), false, `a census room reached for ${claim}`);
    }
    assert.match(experience.slice(0, experience.indexOf("function Trading(")), /<InsightsFinding/);
  });

  it("makes no setup profitability claim", () => {
    assert.doesNotMatch(markup(setups), /profit|\bbest\b|\bworst\b|win rate|P&L/i);
    /* Both the room and the chapter's own standing line say what is absent and why. */
    assert.match(markup(setups).replace(/\s+/g, " "), /attaches no money to a setup/);
    assert.match(setups.replace(/\s+/g, " "), /No money, no win rate, no ranking\./);
    const lib = read("lib/trading/insight-presentation.ts");
    assert.match(lib.replace(/\s+/g, " "), /never money, never a win rate, never a ranking/);
  });

  /* The longest bar is the most frequently named, never the most damaging. */
  it("attaches no cost to anything the trader noticed", () => {
    const noticed = experience.slice(experience.indexOf("function Noticed("), experience.indexOf("function Record("));
    assert.match(markup(noticed).replace(/\s+/g, " "), /attaches no money and no cost to any of them/);
    assert.doesNotMatch(markup(noticed), /worst|severity|damage|cost you/i);
  });

  /* Two marginal tallies are not a joint distribution and must never read as one. */
  it("relates the two tallies to each other nowhere", () => {
    assert.match(experience, /lg:grid-cols-2/, "side by side, never joined");
    assert.doesNotMatch(markup(experience), /combined|together they|overall score/i);
  });

  /*
   * A trader who reads a finding and learns a screen later that it came from the most recent
   * four hundred of twelve hundred trades has been told too late.
   */
  it("states the window and its truncation, unconditionally", () => {
    assert.match(experience, /\{view\.scope\}/);
    assert.match(experience, /\{view\.span \?\? "No trading days read\."\}/);
    assert.doesNotMatch(experience, /window\.truncated/);
  });

  it("composes no percentage of its own anywhere", () => {
    assert.equal(markup(experience).includes("percent("), false);
    for (const [name, source] of Object.entries(PARTS)) {
      assert.equal(markup(source).includes("%}"), false, `${name} wrote a percentage into text`);
    }
    assert.match(experience, /\{view\.coverage\.percent\}/, "it renders only what it was handed");
    assert.match(setups, /\{row\.percent\}/);
    assert.match(marks, /\{segment\.percent\}/);
  });
});

/* ──────────────────────────────────────────────────────────── the instruments ───── */

describe("what each instrument may draw", () => {
  /*
   * Every other way of drawing two groups is a proportion, and a proportion is precisely the
   * thing that lets six trades look as substantial as sixty. One mark per trade cannot.
   */
  it("draws a comparison in units, never in proportions", () => {
    assert.match(marks, /export function DotField/);
    assert.match(marks, /Array\.from\(\{ length: group\.n \}/);
    assert.match(marks, /repeat\(\$\{columns\}, 7px\)/);
    assert.match(finding, /columns=\{question\.columns\}/);
    assert.equal(experience.includes("columnsFor"), false, "the width comes from the evidence layer");
  });

  /* A single tally shares one denominator, so a band is exactly what it is. */
  it("draws a tally as a band, in the domain's own order and in no hue", () => {
    assert.match(marks, /const INK = \["bg-text\/75"/);
    const band = marks.slice(marks.indexOf("export function TallyBand"));
    for (const forbidden of ["error", "green", "accent", "emerald"]) {
      assert.equal(markup(band).includes(forbidden), false, `a tally must not be ${forbidden}`);
    }
  });

  /* The counts never wait; only the picture does. */
  it("draws a share only where the evidence carries one", () => {
    assert.match(marks, /drawn = true/);
    assert.match(marks, /\{drawn && run > 0 \? \(/);
    assert.match(experience, /drawn=\{tally\.drawable\}/);
    assert.match(setups, /drawn=\{row\.drawable\}/);
    const key = marks.slice(marks.indexOf("export function TallyKey"));
    assert.equal(key.includes("drawn"), false, "counts are never withheld");
    assert.match(key, /\{segment\.n\}/);
  });

  /* Length is the sample, so a perfect record on three cannot look like one on forty. */
  it("runs every setup's band to what that setup carries", () => {
    assert.match(setups, /extent=\{row\.extent\.value\}/);
    assert.match(marks, /width: `\$\{run \* 100\}%`/);
  });

  /*
   * The answer is what a trader came for; the five tests are what they check when they doubt
   * it. In front of the finding they would make every visit cost a paragraph of methodology.
   */
  /*
   * Discovery, then evidence, then methodology. The separation figure and the five tests sit
   * behind a fold because they are how a reader audits the claim rather than what it is; the
   * caution is the one line that may never be folded away.
   */
  /*
   * The answer is what a trader came for; the five tests are what they check when they doubt
   * it. In front of the finding they would make every visit cost a paragraph of methodology,
   * and leaving them out entirely would make the claim unanswerable.
   */
  it("folds the guardrails under the finding rather than in front of it", () => {
    assert.match(finding, /<details className="group border-line mt-8 border-t pt-5">/);
    assert.equal(finding.includes("<details open"), false, "closed until asked for");
    assert.match(finding, /\{found \? "What this had to clear" : "Where this stands"\}/);
    assert.match(finding, /gates\.map\(\(gate\) => \{/);

    /* The counts lead, with the separation and the basis beside them rather than folded. */
    const front = finding.slice(
      finding.indexOf('{question.state === "found" ? ('),
      finding.indexOf("function Side"),
    );
    assert.match(front, /\{question\.statement\}/);
    assert.match(front, /\{question\.separation\}/);
    assert.match(front, /\{question\.basis\}/);
    assert.ok(
      front.indexOf("question.statement") < front.indexOf("question.separation"),
      "the counts come before how far apart they were",
    );
  });

  /* A refused comparison surrenders every outcome figure — there is no path to render one. */
  it("has no path that draws a figure for a withheld guardrail", () => {
    assert.match(finding, /\{gate\.reads \?\? "not reported"\}/);
    assert.match(finding, /withheld: \{/);
    const refused = finding.slice(finding.indexOf("      ) : ("), finding.indexOf("{question.gates.length"));
    for (const forbidden of ["populations", "money", "statement", "separation"]) {
      assert.equal(markup(refused).includes(forbidden), false, `the refusal branch reached for ${forbidden}`);
    }
  });

  /*
   * A month of trading sits far below every floor in EVIDENCE. A stroke joining two census
   * counts would be the most persuasive wrong thing this product could show somebody.
   */
  it("draws the record's shape without ever drawing a trend", () => {
    for (const forbidden of ["<path", "<polyline", "trend", "improv", "average", "moving"]) {
      assert.equal(markup(months).toLowerCase().includes(forbidden), false, forbidden);
    }
    assert.match(months, /shape\.peak/, "heights are relative to the busiest month");
    assert.match(months, /period\.trades === 0\) return null/, "a quiet month keeps its place");
    assert.match(months, /shape\.years\[index\]/, "years are navigation, not comparison");
  });

  /* Emerald marks a gain, a cleared test, a found chapter and an open row. Nothing else. */
  it("spends the accent only where it carries a meaning", () => {
    for (const [name, source] of [["marks", marks], ["months", months]] as const) {
      const spent = markup(source).match(/accent/g)?.length ?? 0;
      assert.ok(spent <= 3, `${name} spends the accent ${spent} times`);
    }
    assert.match(finding, /side\.gained \? "text-accent" : "text-faint"/);
    assert.match(finding, /met: \{ ink: "text-accent"/);
    for (const source of [marks, months, register, setups]) {
      assert.equal(markup(source).includes("text-error"), false);
    }
  });
});

describe("what a screen reader is given", () => {
  it("names every finding, room and opened setup from its own heading", () => {
    assert.match(finding, /aria-labelledby=\{headingId\}/);
    assert.equal(finding.match(/id=\{headingId\}/g)?.length, 1);
    assert.match(finding, /<h3\s*\n?\s*id=\{headingId\}/);
    assert.match(setups, /aria-label=\{`\$\{row\.name\}, opened`\}/);
    assert.equal(experience.match(/<h1/g)?.length, 1);
    assert.equal(page.match(/<h1/g)?.length ?? 0, 0, "the route renders no chrome of its own");
  });

  /* Every drawing is a picture of figures the reader already has in words. */
  it("gives every drawing a reading in words", () => {
    assert.match(months, /role="img"/);
    assert.match(months, /aria-label=\{shape\.description\}/);
    assert.match(finding, /<span className="sr-only"> of \{side\.n\} trades\.<\/span>/);
    assert.match(setups, /<span className="sr-only">\{row\.sentence\}<\/span>/);
    assert.match(finding, /<span className="sr-only">: \{look\.said\}\. <\/span>/);
    assert.match(experience, /<p className="sr-only">\{view\.coverage\.sentence\}<\/p>/);
  });

  it("never announces a drawing as a control reporting a value", () => {
    for (const [name, source] of Object.entries(PARTS)) {
      for (const forbidden of ['role="meter"', "aria-valuenow", 'role="progressbar"']) {
        assert.equal(source.includes(forbidden), false, `${name}: ${forbidden}`);
      }
    }
    assert.match(marks, /<span\n?\s*aria-hidden="true"\n?\s*className=\{cn\("grid w-fit/);
  });

  it("keeps every tally and every guardrail a real definition list", () => {
    for (const source of [marks, finding]) {
      assert.match(source, /<dl className/);
      assert.match(source, /<dt className/);
      assert.match(source, /<dd className/);
      /* dt and dd may be wrapped in one div and no deeper, or it stops being a list. */
      assert.doesNotMatch(source, /<div[^>]*>\s*\n\s*<div[^>]*>\s*\n\s*<dt/);
    }
  });

  it("announces the room and the account change politely", () => {
    assert.match(experience, /aria-live="polite"/);
    assert.match(experience, /\{open\.name\} for \{accountDisplayName\(account\)\}/);
  });
});

describe("the loading boundary", () => {
  it("keeps the masthead and the register's footprint identical to the page", () => {
    const title = (source: string) => {
      const at = source.indexOf('<SectionLabel as="p">Insights</SectionLabel>');
      return source.slice(at, source.indexOf("</h1>", at)).replace(/\s+/g, " ").trim();
    };
    assert.equal(title(loading), title(experience), "nothing in the masthead may move");
    assert.match(loading, /max-w-\[82rem\] pb-24/);
    assert.match(experience, /max-w-\[82rem\] pb-24/);
    /* The navigation must not jump under the cursor of somebody who is mid-click. */
    assert.match(loading, /grid-cols-2 gap-2 motion-safe:animate-pulse sm:grid-cols-3 lg:grid-cols-5/);
    assert.match(register, /grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5/);
  });

  /* Which room opens depends on the account; drawing one before it resolves rearranges four. */
  it("draws no placeholder for a particular chapter's contents", () => {
    const drawn = markup(loading).toLowerCase();
    for (const absent of ["what it's worth", "your setups", "noticing", "the record", "open these trades"]) {
      assert.equal(drawn.includes(absent), false, absent);
    }
  });

  it("stands the field up empty in the page's own mark", () => {
    assert.match(loading, /gridTemplateColumns: "repeat\(6, 7px\)"/);
    assert.match(loading, /size-\[7px\] rounded-full border/);
    assert.match(loading, /grid w-fit gap-\[5px\]/);
    assert.match(marks, /grid w-fit gap-\[5px\]/, "the same pitch the page draws at");
  });

  it("is still for a trader who asked for less motion", () => {
    assert.match(loading, /motion-safe:animate-pulse/);
    assert.equal(loading.includes(" animate-pulse"), false);
    assert.match(months, /motion-safe:animate-reveal/);
  });

  it("announces itself once, and hides the placeholders", () => {
    assert.equal(loading.match(/role="status"/g)?.length, 1);
    assert.match(loading, /<span className="sr-only">/);
    assert.match(loading, /aria-hidden="true"/);
  });
});

describe("a record that has been kept for years", () => {
  /*
   * A row opens at an address, so a trader can send a coach the setup they are worried about.
   * What opens is the tally and a way into the playbook — deliberately not a way into those
   * trades, because the journal filters on an account and a day range and nothing else.
   */
  it("opens a setup in place, at an address, and links where the scope survives", () => {
    assert.match(experience, /href=\{\(setupId\) => address\("setups", setupId\)\}/);
    assert.match(experience, /closeHref=\{address\("setups"\)\}/);
    assert.match(setups, /href=\{open \? closeHref : href\(row\.setupId\)\}/);
    assert.match(setups, /row\.inPlaybook \? \(/);
    assert.match(setups, /href=\{`\/app\/playbook\/\$\{row\.setupId\}`\}/);
    assert.match(setups, /This historical setup is no longer in your playbook\./);
    assert.equal(setups.includes("/app/trades?"), false, "the journal cannot filter on a setup");
  });

  it("bounds the setup list and says what it left out", () => {
    assert.match(experience, /setupView\(facts\.setups, setupNames, facts\.quality, selectedSetup\)/);
    assert.match(setups, /\{view\.remainder \? `\$\{view\.remainder\} ` : ""\}/);
    assert.match(setups, /\{view\.attributed\.sentence\}/);
    assert.equal(experience.includes("facts.setups.map"), false, "the page never renders them all");
  });

  /*
   * Home promises Vertsai will show a trader the trades it read from. The journal can filter
   * on an account and a day range and nothing else, so that is exactly the scope this link
   * carries — a narrower one would send a trader to a list that is not the one promised.
   */
  it("offers a way into the trades it was read from, scoped to what it read", () => {
    const record = experience.slice(experience.indexOf("function Record("));
    assert.match(record, /new URLSearchParams\(\{ account: account\.id \}\)/);
    assert.match(record, /if \(facts\.window\.oldestTradingDay\) params\.set\("from"/);
    assert.match(record, /if \(facts\.window\.newestTradingDay\) params\.set\("to"/);
    assert.match(record, /href=\{`\/app\/trades\?\$\{params\.toString\(\)\}`\}/);
  });

  /* However long the record gets, the census takes the room it has and no more. */
  it("holds the census to one viewBox at any number of months", () => {
    assert.match(months, /const slot = W \/ shape\.periods\.length/);
    assert.match(months, /Math\.min\(slot \* 0\.6, 30\)/);
    assert.match(months, /preserveAspectRatio="none"/);
  });

  it("adds no read as history grows", () => {
    assert.equal(page.match(/readInsightFacts\(/g)?.length, 1);
  });
});
