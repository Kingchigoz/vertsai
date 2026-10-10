import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { toTradeFormSetup } from "../lib/trading/playbook.ts";

/*
 * Phase 3B, at the surfaces a trader touches.
 *
 * Source contracts rather than a rendered DOM, for the same reason the rest of this
 * repository uses them: these are Server Components reading Firestore, and the property
 * worth pinning is not what a heading says but which query produced it, which uid it was
 * rooted at, and which of two records — the setup now, or the revision then — was used.
 */
const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const form = read("components/app/TradeForm.tsx");
const table = read("components/app/TradeTable.tsx");
const detail = read("app/app/trades/[tradeId]/page.tsx");
const list = read("app/app/trades/page.tsx");
const setupPage = read("app/app/playbook/[setupId]/page.tsx");
const playbookActions = read("app/app/playbook/actions.ts");
const tradeActions = read("app/app/trades/actions.ts");
const entry = read("lib/trading/trade-entry.ts");
const playbook = read("lib/trading/playbook.ts");
const newTradePage = read("app/app/trades/new/page.tsx");
const editTradePage = read("app/app/trades/[tradeId]/edit/page.tsx");

/* ───────────────────────────────────────────────────────────── the picker ───── */

describe("choosing a setup on the Add Trade form", () => {
  it("is one optional field, never a required one", () => {
    assert.match(form, /name="setupId"/);
    assert.match(form, /<option value="">No setup<\/option>/);
    // Nothing may make it required: most of a trader's history has no playbook entry.
    const field = form.slice(form.indexOf('id="setupId"'), form.indexOf("</Field>", form.indexOf('id="setupId"')));
    assert.equal(/\brequired\b/.test(field), false, "the setup must stay optional");
  });

  it("offers only compatible active setups and derives advanced direction from fills", () => {
    assert.match(form, /const assignable = active\.filter\(\(setup\) => setupSuitsTrade\(setup, context\)\)/);
    assert.match(form, /<optgroup label="Fits this trade">/);
    assert.doesNotMatch(form, /<optgroup label="Your other setups">/);
    assert.match(form, /const firstFill = fills\.find/);
    assert.match(form, /entryMode === "fills"/);
    assert.match(form, /const context = \{ market, direction: tradeDirection \};/);
    assert.match(form, /\}, \[direction, entryMode, fills, market, setupId, setups\]\);/);
  });

  it("never assigns or unassigns a setup by itself", () => {
    // The only writer of the selection is the select's own onChange.
    assert.equal(form.match(/setSetupId/g)?.length, 2, "one state hook, one onChange");
    assert.match(form, /onChange=\{setSetupId\}/);
  });

  it("keeps an archived or newly incompatible selection visible", () => {
    assert.match(
      form,
      /setup\.status === "archived" \|\| !assignable\.some/,
    );
    assert.match(form, /const active = setups\.filter\(\(setup\) => setup\.status === "active"\)/);
    assert.match(form, /Archived/);
  });

  it("shows a stale or deleted selection rather than dropping it silently", () => {
    assert.match(form, /missing: setupId !== "" && !setups\.some\(\(setup\) => setup\.id === setupId\)/);
    assert.match(form, /Setup no longer available/);
  });

  /*
   * A correct filter that says nothing is indistinguishable from a broken one. A trader
   * whose only setup is long, entering a short, saw an empty list and concluded the
   * selector did not work.
   */
  it("says why the list is short, including when it is empty", () => {
    assert.match(form, /Only setups that match this trade's market and direction appear here\./);
    assert.match(form, /None of your setups match this trade's market and direction\./);
    assert.match(form, /Nothing in your playbook yet\. A trade does not need one\./);

    // The empty-list wording is chosen from the compatible list, not the whole playbook.
    assert.match(form, /setupGroups\.assignable\.length === 0 && !setupGroups\.retained/);
  });

  it("offers a way to write a setup without losing the trade", () => {
    const detour = form.slice(form.indexOf("const leaveToAddSetup"), form.indexOf("</Select>"));
    // The half-written trade is kept before the navigation, not after it.
    assert.match(detour, /preserveCreateAttempt\(\);/);
    assert.match(detour, /router\.push\("\/app\/playbook\/new"\);/);
    assert.ok(detour.indexOf("preserveCreateAttempt()") < detour.indexOf("router.push"));
    assert.match(form, /onClick=\{leaveToAddSetup\}/);
    assert.match(form, />\s*Add setup\s*<\/button>/);

    // The same understated treatment as Add account, not a new one.
    const affordance = form.slice(form.indexOf("onClick={leaveToAddSetup}"));
    assert.match(
      affordance,
      /className="border-line text-muted hover:text-accent mt-1 inline-flex w-fit items-center gap-1\.5 border-t pt-3 text-small transition-colors duration-150"/,
    );
  });

  it("keeps Add setup out of the values the field can hold", () => {
    const opens = form.indexOf('name="setupId"');
    assert.ok(opens > -1);
    const select = form.slice(opens, form.indexOf("</Select>", opens));

    assert.equal(select.includes("Add setup"), false, "it is navigation, never a selection");
    assert.equal(select.includes("leaveToAddSetup"), false);
    // Still exactly four options, and every one of them a real stored value: no setup,
    // a selection that has gone missing, the retained one, and the compatible list.
    assert.equal(select.match(/<option/g)?.length, 4, "no fifth kind of option appeared");
    assert.match(select, /<option value="">No setup<\/option>/);
  });

  it("sends the rules nowhere near the browser", () => {
    const mapperStart = playbook.indexOf("export function toTradeFormSetup");
    const mapper = playbook.slice(mapperStart, playbook.indexOf("\n}\n", mapperStart) + 3);
    assert.match(mapper, /export function toTradeFormSetup/);
    assert.equal(mapper.includes("rules"), false, "a dropdown has no use for the rule text");
    assert.deepEqual(
      toTradeFormSetup({
        id: "main-pattern",
        name: "Main Pattern",
        market: "stocks",
        direction: "both",
        status: "active",
      }),
      {
        id: "main-pattern",
        name: "Main Pattern",
        market: "stocks",
        direction: "both",
        status: "active",
      },
    );
  });

  it("prepares setup options in a server-safe module for both Trade routes", () => {
    assert.doesNotMatch(form, /export function toTradeFormSetup/);
    for (const page of [newTradePage, editTradePage]) {
      assert.match(page, /import \{ TradeForm \} from "@\/components\/app\/TradeForm"/);
      assert.match(page, /import \{ toTradeFormSetup \} from "@\/lib\/trading\/playbook"/);
      assert.doesNotMatch(
        page,
        /import \{[^}]*toTradeFormSetup[^}]*\} from "@\/components\/app\/TradeForm"/,
      );
      assert.match(page, /setups=\{setups\.map\(toTradeFormSetup\)\}/);
    }
  });

  it("carries the selection in the draft, and nowhere else", () => {
    assert.match(form, /const \[setupId, setSetupId\] = useState\(initial\.setupId\)/);
    const draft = form.slice(form.indexOf("const currentDraft"), form.indexOf("/* Keep an unfinished create current"));
    assert.match(draft, /^\s+setupId,$/m, "the draft must include the selection");
    assert.match(draft, /\[\n\s+initial\.financialMode,\n\s+accountId,\n\s+setupId,/, "and re-save when it changes");
  });
});

/* ─────────────────────────────────────────────────── the server's authority ───── */

describe("what the server does with the id it was sent", () => {
  it("takes it as untrusted text and resolves it in the transaction", () => {
    assert.match(tradeActions, /setupId: text\(formData, "setupId"\)/);
    assert.match(entry, /setupId: raw\.setupId\.trim\(\) === "" \? null : raw\.setupId\.trim\(\)/);
    // No ownership decision in the pure layer — there is nothing there to decide it with.
    assert.equal(entry.includes("getSetup"), false);
  });

  it("reports a refused setup on the field rather than as a broken trade", () => {
    assert.match(tradeActions, /function setupRefusal\(error: unknown\): TradeFormState \| null/);
    assert.match(tradeActions, /errors: \{ setupId: error\.message \}/);
    assert.equal(
      tradeActions.match(/setupRefusal\(error\) \?\?/g)?.length,
      2,
      "both create and edit must map it",
    );
  });

  it("carries the association through a note edit instead of dropping it", () => {
    // updateTrade rebuilds the whole document, so anything not carried here is lost.
    const note = tradeActions.slice(tradeActions.indexOf("const input: TradeUpdateInput = {", tradeActions.indexOf("updateTradeNoteAction")));
    assert.match(note, /setupId: existing\.setup\?\.setupId \?\? null/);
  });
});

/* ──────────────────────────────────────────────────────────── trade detail ───── */

describe("the setup on a trade", () => {
  it("reads the setup beneath the session uid, beside the trade's own link", () => {
    assert.match(detail, /getSetup\(user\.uid, trade\.setup\.setupId\)/);
    assert.match(
      detail,
      /getSetupRevision\(user\.uid, trade\.setup\.setupId, trade\.setup\.revision\)/,
    );
  });

  it("says all three things a trade can say about its setup", () => {
    assert.match(detail, /No setup assigned/);
    assert.match(detail, /href=\{`\/app\/playbook\/\$\{setup\.id\}`\}/);
    assert.match(detail, /\{setupRevision\.name\}/);
    assert.match(detail, /\{describeSetup\(setupRevision\)\}/);
    assert.match(detail, /setup\?\.status === "archived"/);
  });

  it("notices that the playbook has moved on without claiming to explain how", () => {
    assert.match(detail, /setup\.revision !== trade\.setup\.revision/);
    assert.match(detail, /has been edited since this trade was filed under it/);
    // No revision numbers on the page, and no diff: both are Phase 3C.
    assert.equal(/Revision \{/.test(detail), false);
  });

  it("does not grow a second way to write the trade", () => {
    const panel = detail.slice(detail.indexOf('title="Setup"'), detail.indexOf('title="Position"'));
    for (const writer of ["<form", "action=", "useState"]) {
      assert.equal(panel.includes(writer), false, `${writer} belongs on Edit trade`);
    }
  });
});

/* ───────────────────────────────────────────────────────────── trades list ───── */

describe("the setup in the trades table", () => {
  it("joins each historical name rather than silently using the setup's current name", () => {
    assert.match(list, /await listSetups\(user\.uid\)/);
    assert.match(list, /getSetupRevision\(/);
    assert.match(list, /name: revision\.name/);
    assert.match(list, /setups=\{setupsByTrade\}/);
    assert.match(table, /setups\.get\(trade\.id\)\?\.name/);
    // Archived included: a row may well be filed under a setup since retired.
    assert.equal(/listSetups\(user\.uid, \{ status/.test(list), false);
  });

  it("costs the mobile table no width", () => {
    assert.match(table, /hidden px-5 py-3 text-left md:table-cell/);
    assert.match(table, /<td className="hidden px-5 py-3\.5 md:table-cell">/);
    // Below md the information moves into the Symbol cell instead of widening the table.
    assert.match(table, /<span className="text-muted block md:hidden">/);

    /*
     * This used to pin min-w-[48rem] outright. That was the right guard for the wrong
     * thing: the claim is that *the setup column* adds no width below md, not that the
     * table's minimum is frozen against every later column. The Fills column has since
     * widened it legitimately, so the claim is now checked directly — both halves of the
     * setup column are hidden until md, so neither contributes to the narrow layout.
     */
    const setupHeader = /<th[^>]*className="([^"]*)"[^>]*>\s*Setup/.exec(table)?.[1] ?? "";
    assert.match(setupHeader, /\bhidden\b/);
    assert.match(setupHeader, /\bmd:table-cell\b/);
  });

  it("leaves row navigation, selection and bulk deletion exactly as they were", () => {
    assert.match(table, /ROW_INTERACTIVE_SELECTOR/);
    assert.match(table, /router\.push\(`\/app\/trades\/\$\{tradeId\}`\)/);
    assert.match(table, /selection\.onToggle\(trade\.id, event\.target\.checked\)/);
    assert.match(table, /headerCheckboxState\(pageIds, selection\.selected\)/);
    // The setup column is never a click target, so it cannot swallow a row click.
    const cell = table.slice(table.indexOf('<td className="hidden px-5 py-3.5 md:table-cell">'));
    assert.equal(cell.slice(0, cell.indexOf("</td>")).includes("href"), false);
  });

  it("is absent where it was not asked for", () => {
    assert.match(table, /setups\?: TradeTableSetups;/);
    assert.match(table, /\{setups \? \(/);
  });
});

/* ─────────────────────────────────────────────────────────── playbook side ───── */

describe("the trades a setup was used for", () => {
  const performance = read("lib/firestore/playbook-performance.ts");

  /*
   * The setup's figures and Example Trades come from the trades filed under it, read
   * through the Trades repository's own public reader, unchanged and rooted at this uid.
   */
  it("reads this setup's own trades, under this uid, through the Trades reader", () => {
    assert.match(setupPage, /readSetupPerformance\(user\.uid, setup\.id\)/);
    assert.match(performance, /listTradesForSetup\(uid, setupId, SETUP_STATS_CAP \+ 1\)/);
    assert.doesNotMatch(performance, /collection\(|getAdminDb/);
  });

  // The boundary itself (999, 1,000, 1,001) is exercised at runtime in playbook-stats.test.ts.
  it("settles the read through the one bounded rule, at the same cap it queried with", () => {
    assert.match(performance, /return boundSetupPerformance\(trades, SETUP_STATS_CAP\)/);
  });

  it("lists real trades, each linked to itself, and says when it is showing only the latest", () => {
    const parts = read("components/app/PlaybookParts.tsx");
    assert.match(parts, /href=\{`\/app\/trades\/\$\{trade\.id\}`\}/);
    assert.match(parts, /most recent of/);
    assert.match(parts, /Trades you file under this setup appear here\./);
  });

  it("shows no R-based figure, because a trade's planned risk is not recorded", () => {
    for (const source of [setupPage, read("app/app/playbook/page.tsx"), read("components/app/PlaybookParts.tsx")]) {
      assert.doesNotMatch(source, /Avg R|Expectancy|R-multiple|\br\s*=/);
    }
  });

  it("never adds money across currencies", () => {
    const parts = read("components/app/PlaybookParts.tsx");
    assert.match(parts, /const one = stats\.single;/);
    assert.match(setupPage, /CurrencyBreakdown/);
  });
});

/* ──────────────────────────────────────────────────────────────── deletion ───── */

describe("deleting a setup that trades depend on", () => {
  it("refuses rather than leaving trades pointing at nothing", () => {
    assert.match(playbookActions, /usedBy = await countTradesForSetup\(uid, setupId\)/);
    assert.match(playbookActions, /if \(usedBy > 0\) \{/);
    assert.match(playbookActions, /Archive it instead/);

    // The count is taken before deleteSetup is ever reached.
    assert.ok(
      playbookActions.indexOf("countTradesForSetup(uid, setupId)") <
        playbookActions.indexOf("await deleteSetup(uid, setupId)"),
    );
  });

  it("still deletes nothing but the setup and its own files", () => {
    const action = playbookActions.slice(playbookActions.indexOf("export async function deleteSetupAction"));
    assert.match(action, /purgeSetupExamples\(uid, setupId\)/);
    assert.match(action, /purgeSetupRevisions\(uid, setupId\)/);
    assert.equal(action.includes("deleteTrade"), false, "no trade is ever cascaded");
  });

  it("refuses cleanly when it cannot tell how many trades there are", () => {
    assert.match(playbookActions, /could not check which trades use this setup\. Nothing was deleted/);
  });
});

/* ─────────────────────────────────────────────── a playbook is the trader's ───── */

/*
 * A playbook belongs to the trader, not to an account: a setup lives at
 * users/{uid}/setups with no accountId, and one setup is used across every account the
 * trader holds. That is a decision, not an omission, and these pin its two visible
 * consequences — the Playbook page offers no account to choose between, and it needs no
 * account to exist, so a trader with none can still open it and start writing.
 */
describe("the playbook is trader-wide", () => {
  const playbookPage = read("app/app/playbook/page.tsx");
  const firstRun = read("components/app/PlaybookFirstRun.tsx");
  const newSetupPage = read("app/app/playbook/new/page.tsx");

  it("shows no account chooser on the Playbook page", () => {
    for (const source of [playbookPage, firstRun]) {
      assert.doesNotMatch(source, /CalendarAccountSelect|AccountSelect/);
    }
  });

  it("reads no accounts and honours no account query to render it", () => {
    assert.doesNotMatch(playbookPage, /listAccounts|params\.account|\?account=/);
    assert.doesNotMatch(firstRun, /TradingAccount|accountHref|accounts=/);
  });

  it("stores and lists setups under the trader, with no account on them", () => {
    assert.match(playbookPage, /listSetups\(user\.uid\)/);
    assert.doesNotMatch(playbook, /accountId/);
  });

  it("lets a trader with no accounts reach the first run and the create flow", () => {
    assert.match(playbookPage, /if \(setups\.length === 0\)/);
    assert.match(firstRun, /createHref/);
    assert.doesNotMatch(newSetupPage, /listAccounts|accounts\.length|account/i);
  });
});
