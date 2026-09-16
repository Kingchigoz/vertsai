import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const list = readFileSync(new URL("../components/app/AccountList.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/app/accounts/page.tsx", import.meta.url), "utf8");

/*
 * Prose is where these files argue with themselves — including about the very words they
 * must never put on screen. Assertions about what a trader reads look at the markup.
 */
const markup = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/*
 * The accounts page is an overview, so its unit is a row. The figures used to sit under
 * the identity, which cost every account a second band of height and made twenty of them
 * a page nobody scrolls.
 */
/*
 * The accounts page is an overview, and its unit is a panel.
 *
 * It was a row, and a row said an account is an entry in a list of accounts. It is not: it
 * is a pot of somebody else's money with rules attached, or it is the trader's own savings,
 * and reading one should not feel like reading the other. What a row could not carry was the
 * single thing an evaluation is actually lived against — how far along its target it is.
 *
 * The cost of a panel is height, and height is what makes six accounts unbrowsable. So the
 * panel earns its height rather than reserving it: identity and figures always, and a
 * standing band only where the trader has configured a target for it to be measured against.
 */
describe("an account reads as one panel", () => {
  const panel = () => list.slice(list.indexOf("function AccountPanel"), list.indexOf("function TargetStanding"));

  it("is a contained surface rather than a line in a list", () => {
    assert.match(panel(), /rounded-2xl border/);
    assert.match(panel(), /bg-surface/);
    assert.equal(/border-b last:border-b-0/.test(list), false, "no longer ruled like a table");
  });

  /*
   * The single biggest thing that keeps a panel near the height of the row it replaced:
   * the figures sit beside the identity rather than beneath it, so the band is as tall as
   * the taller of the two rather than the sum.
   */
  it("puts the figures beside the identity rather than under it", () => {
    assert.match(panel(), /flex flex-wrap items-start justify-between gap-x-8 gap-y-3/);
    assert.match(panel(), /<div className="flex shrink-0 items-start gap-x-5">/);
  });

  /*
   * Grouped, not distributed. Stretching the four figures across whatever width they were
   * given pushed Starting toward the middle and made the panel read as a wide table rather
   * than a name with its numbers beside it.
   */
  it("keeps the four figures as one compact group at the right", () => {
    assert.match(panel(), /<dl className="flex gap-x-4 sm:gap-x-9">/);
    const figures = panel().slice(panel().indexOf("<dl"), panel().indexOf("</dl>"));
    assert.equal(/justify-between|flex-1|w-full|grow/.test(figures), false, "nothing stretches them");
  });

  /* One glyph is not worth a band of its own, so the way in rides with the figures. */
  it("carries the arrow without a footer row of its own", () => {
    assert.match(panel(), /<ArrowUpRight/);
    assert.equal(panel().match(/<ArrowUpRight/g)?.length, 1);
    assert.equal(/border-t pt-4|mt-3 flex items-center justify-between/.test(panel()), false);
  });

  /*
   * The capital kind is the heading this panel already sits under and the currency is on
   * every figure in it, so a chip of each was a band of height spent saying both again.
   */
  it("does not repeat the capital kind or the currency inside the panel", () => {
    assert.equal(panel().includes("<CapitalKindBadge"), false);
    assert.equal(panel().includes("account.currency"), false);
    assert.equal(list.includes("function Chip("), false, "the chip had one consumer and it is gone");

    // The section heading above the panels still carries both.
    assert.match(list, /<SectionLabel as="h2">\{CAPITAL_KIND_LABELS\[kind\]\}<\/SectionLabel>/);
    assert.match(list, /<CapitalKindBadge capitalKind=\{kind\} \/>/);
  });

  /*
   * A grid stood the four figures on end down the right-hand side and left a tall empty
   * space beside the name, which is the whole of why this read as a dashboard. Four items
   * in a flex row are four items in a row at every width.
   */
  /*
   * A zero basis on a wide screen, so the name truncates rather than pushing the figures
   * onto another line — and a full basis on a phone, where the figures genuinely do need
   * their own line and a zero basis would have shrunk the name to nothing instead.
   */
  it("lets the name shrink on a wide screen and take its own line on a narrow one", () => {
    assert.match(panel(), /className="min-w-0 flex-1 max-sm:basis-full"/);
    assert.match(panel(), /truncate text-\[1\.0625rem\]/);
  });

  it("keeps the four figures in a row rather than a grid that can collapse", () => {
    const figures = panel().slice(panel().indexOf("<dl"), panel().indexOf("</dl>"));
    assert.match(figures, /className="flex /);
    assert.equal(/grid-cols/.test(figures), false, "a grid here can become one column");
  });

  /* Archived is a fact about the account, so it rides the line that already carries those. */
  it("says archived on the meta line rather than in a chip", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function accountTitle"));
    assert.match(meta, /account\.status === "archived"\) items\.push\("Archived"\)/);
  });

  /* One wrapping row, so the wide and narrow layouts cannot drift apart. */
  it("draws one layout that reflows rather than two that must agree", () => {
    assert.equal(list.match(/<AccountFigures performance=\{performance\} \/>/g)?.length, 1);
    assert.equal(list.match(/function AccountFigures\b/g)?.length, 1);
    assert.equal(/lg:hidden|hidden .*lg:flex/.test(list), false, "no duplicated copy to keep in step");
  });

  /* Four named figures on a panel are a description list, not four floating spans. */
  it("names each figure as the term for its value", () => {
    assert.match(panel(), /<dl /);
    const figure = list.slice(list.indexOf("function Figure({"), list.indexOf("function AccountFigures"));
    assert.match(figure, /<dt /);
    assert.match(figure, /<dd\b/);
  });

  /*
   * A trader with three Trade The Pool accounts reads the same nine characters three times
   * before reaching the part that says which one this is. The firm goes above the name.
   */
  /*
   * One line, the way a trader says it out loud. Stacking the firm above the name cost
   * every panel a line, and the two halves are one identity rather than two facts.
   */
  it("names the account in one line, firm and account together", () => {
    const title = list.slice(list.indexOf("function accountTitle"), list.indexOf("function AccountPanel"));
    assert.match(title, /`\$\{held\} — \$\{account\.name\}`/);
    assert.match(title, /account\.propFirm \?\? account\.broker \?\? null/, "a cash account names its broker");
    assert.match(panel(), /\{accountTitle\(account\)\}/);
  });

  /* And it is not then repeated as a chip underneath. */
  it("does not say the firm twice", () => {
    assert.equal(panel().includes("<Chip>{account.propFirm"), false);
  });

  it("gives the name the width to itself", () => {
    assert.equal(panel().includes("<PhaseBadge"), false, "the badge no longer sits beside the name");
    assert.match(panel(), /truncate text-\[1\.0625rem\]/);
  });

  /*
   * Two kinds of fact, and only two. A trader with twenty accounts distinguishes stocks
   * from futures, and a live evaluation from a passed one, without opening either.
   */
  it("says the market and the status, and nothing already said elsewhere", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function accountTitle"));

    assert.match(meta, /account\.markets\.map\(\(market\) => MARKET_SPECS\[market\]\.label\)/);
    assert.match(meta, /PROP_PHASE_SHORT_LABELS\[account\.phase\]/);

    assert.equal(list.includes("accountSizeMinor"), false, "starting balance is a figure already");
    assert.equal(list.includes("PROP_PHASE_LABELS["), false, "the long label repeats the group");
  });

  /*
   * One list, one separator between every pair — so an account trading two markets spaces
   * itself exactly like one trading a single market.
   */
  it("separates every pair the same way, however many markets there are", () => {
    assert.match(panel(), /accountMeta\(account\)\.map\(\(item, index\) => \(/);
    assert.match(panel(), /\{index > 0 \? \(/);
    assert.match(panel(), /<span className="text-faint" aria-hidden="true">/);
    assert.match(panel(), /className="flex items-center gap-x-2\.5"/);
    assert.equal(list.includes('.join(" · ")'), false, "one rule for every separator");
  });

  /* Read as text, not drawn as controls. The panel already opens the account. */
  it("carries no control-like furniture in its meta line", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function accountTitle"));
    for (const furniture of ["rounded border", "px-1.5 py-0.5", "border-line text"]) {
      assert.equal(meta.includes(furniture), false, `${furniture} is control furniture`);
    }
  });

  it("gives the accent to a live account and to nothing else", () => {
    const meta = list.slice(list.indexOf("function accountMeta"), list.indexOf("function accountTitle"));

    assert.match(meta, /const live = isLivePhase\(account\.phase\);/);
    assert.match(meta, /live \? "text-accent" : "text-muted"/);
    assert.match(meta, /\{live \? \(\n\s*<span className="bg-accent size-1\.5 shrink-0 rounded-full"/);
    assert.equal(/text-red|text-error|bg-error/.test(meta), false, "a failed account is not an alarm");
  });
});

/*
 * The band that gives an evaluation meaning beyond its balance — and the line it must not
 * cross. Vertsai keeps no equity curve, so everything here is realised and says so.
 */
describe("how far along a target an account is", () => {
  const standing = () => list.slice(list.indexOf("function TargetStanding"), list.indexOf("function Figure({"));

  /* An inset object inside the panel, not three more rows stacked on the bottom of it. */
  it("sits inside the panel as one object", () => {
    assert.match(standing(), /bg-bg border-line mt-3 rounded-xl border px-3\.5 py-2\.5/);
    assert.match(standing(), /h-1 w-full overflow-hidden rounded-full/, "a hairline track, not a bar");
  });

  /* An account with no configured target has nothing here that would be true. */
  it("appears only where a target was actually configured", () => {
    assert.match(list, /const progress = performance \? targetProgress\(performance, account\.rules\) : null;/);
    assert.match(list, /\{progress \? <TargetStanding/);
  });

  it("states the relationship in words as well as drawing it", () => {
    assert.match(standing(), /Progress to profit target/);
    assert.match(standing(), /formatPnl\(progress\.made\)/);
    assert.match(standing(), /of \{formatMoney\(progress\.target\)\}/);
  });

  /*
   * Both the bar and the percentage come from the same division the domain performed. The
   * component rounds nothing: the endpoints carry a truth rule — a hundred only once the
   * target is reached — and a rule like that cannot live where no test of the money looks.
   */
  it("draws the share the domain computed, and computes none of its own", () => {
    assert.match(standing(), /width: `\$\{progress\.share \* 100\}%`/);
    assert.match(standing(), /\$\{progress\.percent\}% of the target/);
    for (const arithmetic of [
      "netPnl.minor /", "profitTargetMinor", "/ target", "Math.min", "Math.max", "Math.round",
    ]) {
      assert.equal(standing().includes(arithmetic), false, arithmetic);
    }
  });

  it("hides the bar from a reader who is not using their eyes", () => {
    assert.match(standing(), /aria-hidden="true"\n\s*className="bg-surface-raised mt-2 h-1/);
  });

  /*
   * The whole reason this band is careful. A firm measures drawdown against an equity
   * curve; Vertsai has realised results and nothing else. Saying the drawdown was untouched
   * would be a claim about a curve that does not exist, on the figure a trader acts on
   * hardest.
   */
  it("calls the cushion realised, and never claims anything about drawdown", () => {
    assert.match(standing(), /realised cushion left/);
    assert.equal(/drawdown/i.test(markup(list)), false, "no drawdown claim reaches the screen");
    assert.equal(/untouched|safe|healthy|breach/i.test(markup(standing())), false);
  });

  /* Reaching a target is arithmetic. Passing an evaluation is the firm's to say. */
  it("never marks an evaluation passed", () => {
    assert.match(standing(), /your firm confirms the outcome/);
    assert.equal(/\bpassed\b|\bqualified\b|\bfailed\b/i.test(markup(standing())), false);
  });

  it("says none of the target is made rather than drawing a bar backwards", () => {
    assert.match(standing(), /progress\.behind/);
    assert.match(standing(), /None of the target made yet/);
  });
});

describe("what the panel must not have become", () => {
  it("is not a table", () => {
    for (const spreadsheet of ["<table", "<thead", "<tbody", "<th ", "<td "]) {
      assert.equal(list.includes(spreadsheet), false, spreadsheet);
    }
  });

  it("is still one link to the account", () => {
    const panel = list.slice(list.indexOf("function AccountPanel"), list.indexOf("function TargetStanding"));
    assert.equal(panel.match(/<Link\b/g)?.length, 1, "the whole panel opens the account");
    assert.match(panel, /href=\{`\/app\/accounts\/\$\{account\.id\}`\}/);
    assert.match(panel, /<ArrowUpRight/);
    assert.equal(list.match(/<Link\b/g)?.length, 1, "and there is no second link inside it");
  });

  /*
   * Height follows substance. Every panel carries identity and figures; only an account with
   * a configured target carries a third band. Padding a cash account to match an evaluation
   * is what turns six accounts into a page nobody scrolls.
   */
  it("reserves no height for a band an account has not earned", () => {
    assert.match(list, /\{progress \? <TargetStanding[^>]*\/> : null\}/);
    assert.equal(list.match(/<TargetStanding/g)?.length, 1, "rendered in one place, conditionally");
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
describe("the panel calculates nothing", () => {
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

  /*
   * Money is coloured by its sign: a gain emerald, a loss red, nothing-yet neutral.
   *
   * The rule is about the sign of a financial figure and nothing else. Red is not this
   * product's colour for things that went badly — the meta line's own test below holds that
   * line for a failed evaluation, which is a state rather than a loss.
   */
  it("colours a gain emerald and a loss red", () => {
    const figure = list.slice(list.indexOf("function Figure({"), list.indexOf("function pnlTone"));
    assert.match(figure, /tone === "gain" \? "text-accent" : tone === "loss" \? "text-error" : "text-text"/);
  });

  it("decides the sign in one place, and calls nought neither", () => {
    const tone = list.slice(list.indexOf("function pnlTone"), list.indexOf("/** The four figures"));
    assert.match(tone, /amount\.minor === 0\) return "plain"/);
    assert.match(tone, /amount\.minor > 0 \? "gain" : "loss"/);
    assert.equal(list.match(/text-error/g)?.length, 1, "one place decides what red means here");
  });

  /* A balance is a position, not a result, so it takes no sign colouring at all. */
  it("colours no figure but the result", () => {
    const figures = list.slice(list.indexOf("function AccountFigures({"));
    assert.equal(figures.match(/\btone=\{/g)?.length, 1, "only Net P&L carries a tone");
    assert.match(figures, /label="Net P&L"[\s\S]{0,160}tone=\{pnlTone\(/);
  });

  /* The target band is handed its figures too; nothing here divides money by money. */
  it("is handed its standing rather than working it out", () => {
    assert.match(list, /targetProgress\(performance, account\.rules\)/);
    assert.match(list, /realisedCushion\(performance, account\.rules\)/);
    assert.equal(list.includes("maxLossMinor"), false, "the rules are read by the domain, not here");
  });
});
