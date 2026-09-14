import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const list = readFileSync(new URL("../components/app/AccountList.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/app/accounts/page.tsx", import.meta.url), "utf8");

/*
 * The accounts page is an overview, so its unit is a row. The figures used to sit under
 * the identity, which cost every account a second band of height and made twenty of them
 * a page nobody scrolls.
 */
describe("an account reads as one row", () => {
  it("puts the figures beside the identity on a wide screen", () => {
    const row = list.slice(list.indexOf("function AccountRow"), list.indexOf("function Figure"));

    // One flex line: identity, figures, arrow.
    assert.match(row, /className="group flex items-center gap-5 py-3\.5"/);
    assert.match(row, /<span className="hidden shrink-0 items-center gap-5 lg:flex">/);

    // And underneath only where there is no room for both.
    assert.match(row, /grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4 lg:hidden/);
  });

  it("draws both layouts from one definition", () => {
    const row = list.slice(list.indexOf("function AccountRow"), list.indexOf("function Figure"));
    assert.equal(
      row.match(/<AccountFigures performance=\{performance\} \/>/g)?.length,
      2,
      "wide and narrow must not drift apart",
    );
    assert.equal(list.match(/function AccountFigures\b/g)?.length, 1);
  });

  /*
   * The name is the strongest thing on the left, so nothing shares its line. The old
   * full-width badge wrapped there, and a wrapped badge costs every row a third line.
   */
  it("gives the name the width to itself", () => {
    const row = list.slice(list.indexOf("function AccountRow"), list.indexOf("function Figure"));
    assert.equal(row.includes("<PhaseBadge"), false, "the badge no longer sits beside the name");
    assert.match(row, /block truncate text-\[1\.0625rem\]/);
  });

  /*
   * Two kinds of fact, and only two. A trader with twenty accounts distinguishes stocks
   * from futures, and a live evaluation from a passed one, without opening either.
   */
  it("says the market and the status, and nothing already said elsewhere", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function AccountRow"));

    assert.match(meta, /account\.markets\.map\(\(market\) => MARKET_SPECS\[market\]\.label\)/);
    assert.match(meta, /PROP_PHASE_SHORT_LABELS\[account\.phase\]/);

    // The account size is a column already, and the group heading already says the kind.
    assert.equal(list.includes("accountSizeMinor"), false, "starting balance is a column");
    assert.equal(list.includes("PROP_PHASE_LABELS["), false, "the long label repeats the group");
  });

  /*
   * One list, one separator between every pair — so an account trading two markets
   * spaces itself exactly like one trading a single market.
   */
  it("separates every pair the same way, however many markets there are", () => {
    const row = list.slice(list.indexOf("function AccountRow"), list.indexOf("function Figure"));

    assert.match(row, /accountMeta\(account\)\.map\(\(item, index\) => \(/);
    assert.match(row, /\{index > 0 \? \(/);
    assert.match(row, /<span className="text-faint" aria-hidden="true">/);

    // The gap is the same inside a pair and between pairs, so the middot sits evenly.
    assert.match(row, /className="text-muted mt-1\.5 flex flex-wrap items-center gap-x-2\.5 gap-y-1 text-body"/);
    assert.match(row, /className="flex items-center gap-x-2\.5"/);

    // Markets are no longer glued by a separator of their own.
    assert.equal(list.includes('.join(" · ")'), false, "one rule for every separator");
  });

  /*
   * Read as text, not drawn as controls. Outlined badges looked like something to press,
   * and there is nothing to press — the row already opens the account.
   */
  it("carries no control-like furniture", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function Figure"));

    for (const furniture of ["rounded border", "bg-surface", "px-1.5 py-0.5", "border-line text"]) {
      assert.equal(meta.includes(furniture), false, `${furniture} is control furniture`);
    }
    // Secondary to the name above it, which is larger still.
    assert.match(list, /block truncate text-\[1\.0625rem\]/);
  });

  it("gives the accent to a live account and to nothing else", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function AccountRow"));

    assert.match(meta, /const live = isLivePhase\(account\.phase\);/);
    assert.match(meta, /live \? "text-accent" : "text-muted"/);
    // The dot is drawn only for a live account, and it is three pixels.
    assert.match(meta, /\{live \? \(\n\s*<span className="bg-accent size-1\.5 shrink-0 rounded-full"/);
    assert.equal(/text-red|text-error|bg-error/.test(meta), false, "a failed account is not an alarm");
  });

});

describe("what the row must not have become", () => {
  it("is not a table", () => {
    for (const spreadsheet of ["<table", "<thead", "<tbody", "<th ", "<td "]) {
      assert.equal(list.includes(spreadsheet), false, spreadsheet);
    }
  });

  it("is still one link to the account", () => {
    const row = list.slice(list.indexOf("function AccountRow"), list.indexOf("function Figure"));
    assert.equal(row.match(/<Link\b/g)?.length, 1, "the whole row opens the account");
    assert.match(row, /href=\{`\/app\/accounts\/\$\{account\.id\}`\}/);
    assert.match(row, /<ArrowUpRight/);
  });

  it("keeps the grouping, the meanings and the archived section", () => {
    assert.match(list, /groupByCapitalKind\(active\)/);
    assert.match(list, /CAPITAL_KINDS\.filter\(\(kind\) => grouped\[kind\]\.length > 0\)/);
    assert.match(list, /CAPITAL_KIND_MEANING\[kind\]/);
    assert.match(list, /archived\.length > 0/);
  });

  /*
   * The filter bar answers the same question the working scope did, so the page no
   * longer renders the scope control — two ways to narrow one list left no way to tell
   * which one had. The scope itself is not deleted: nothing else reads it today, and
   * whatever reads it next will find it where it was.
   */
  it("no longer offers a second way to narrow the same list", () => {
    assert.equal(page.includes("AccountScopeSelect"), false, "the control is gone from this page");
    assert.equal(page.includes("scopeMixesCapitalKinds"), false);
    assert.equal(page.includes("getScopePreference"), false, "and it is not read for nothing");

    // The machinery is untouched, and still exported for its next consumer.
    const scope = readFileSync(new URL("../lib/trading/scope.ts", import.meta.url), "utf8");
    assert.match(scope, /export function resolveScope/);
    assert.match(scope, /export function isScopeValid/);
    const actions = readFileSync(new URL("../app/app/accounts/actions.ts", import.meta.url), "utf8");
    assert.match(actions, /export async function setScopeAction/);
  });

  it("still says how many accounts are being shown", () => {
    assert.match(page, /filtered\.length === accounts\.length/);
    assert.match(page, /\$\{filtered\.length\} of \$\{accounts\.length\} accounts/);
  });
});

/*
 * The figures are presentation here. Every number comes from the same calculation the
 * account's own page uses, and this file does no arithmetic of its own.
 */
describe("the row calculates nothing", () => {
  it("formats what it is handed and no more", () => {
    for (const arithmetic of ["addMoney", "startingBalanceMinor +", "netPnlMinor +", "reduce(", "winRate"]) {
      assert.equal(list.includes(arithmetic), false, arithmetic);
    }
    assert.match(list, /formatCapital\(performance\.startingBalance\)/);
    assert.match(list, /formatCapital\(performance\.currentBalance\)/);
    assert.match(list, /formatPnl\(performance\.netPnl\)/);
  });

  it("is fed by the same two functions the account page uses", () => {
    assert.match(page, /accountTotalsFor\(/);
    assert.match(page, /accountPerformance\(account, totals\.get\(account\.id\) \?\? \{ status: "unavailable" \}\)/);
  });

  /* Net P&L follows the product's convention: gains take the accent, nothing takes red. */
  it("colours a gain and nothing else", () => {
    const figure = list.slice(list.indexOf("function Figure({"), list.indexOf("function AccountFigures"));
    assert.match(figure, /tone === "gain" \? "text-accent" : "text-text"/);
    assert.equal(/text-red|text-error|bg-red/.test(list), false);
  });
});
