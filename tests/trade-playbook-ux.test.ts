import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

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

  it("sends the rules nowhere near the browser", () => {
    assert.match(form, /export function toTradeFormSetup\(setup: Setup\): TradeFormSetup/);
    const mapper = form.slice(form.indexOf("export function toTradeFormSetup"), form.indexOf("interface TradeFormProps"));
    assert.equal(mapper.includes("rules"), false, "a dropdown has no use for the rule text");
  });

  it("carries the selection in the draft, and nowhere else", () => {
    assert.match(form, /const \[setupId, setSetupId\] = useState\(initial\.setupId\)/);
    const draft = form.slice(form.indexOf("const currentDraft"), form.indexOf("/* Keep an unfinished create current"));
    assert.match(draft, /^\s+setupId,$/m, "the draft must include the selection");
    assert.match(draft, /\[\n\s+accountId,\n\s+setupId,/, "and re-save when it changes");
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
    const note = tradeActions.slice(tradeActions.indexOf("const input: TradeInput = {", tradeActions.indexOf("updateTradeNoteAction")));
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
    assert.match(table, /min-w-\[48rem\]/, "the table's width must not have changed");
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
  it("asks for this setup's trades, under this uid, and counts the rest", () => {
    assert.match(setupPage, /listTradesForSetup\(user\.uid, setup\.id\)/);
    assert.match(setupPage, /countTradesForSetup\(user\.uid, setup\.id\)/);
    assert.match(setupPage, /<TradeTable trades=\{usingTrades\} accounts=\{accountsById\} \/>/);
    assert.match(setupPage, /Trades using this setup/);
  });

  it("is honest that it is showing a page rather than a history", () => {
    assert.match(setupPage, /usingCount > usingTrades\.length/);
    assert.match(setupPage, /most recent are shown/);
  });

  it("is not a statistics panel", () => {
    const section = setupPage.slice(setupPage.indexOf("Trades using this setup"), setupPage.indexOf("deletion ──"));
    for (const later of ["winRate", "win rate", "expectancy", "Expectancy", "adherence", "average"]) {
      assert.equal(section.includes(later), false, `${later} is Phase 3C`);
    }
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
