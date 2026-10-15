import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, it } from "node:test";

import { ROW_INTERACTIVE_SELECTOR } from "../lib/trade-row.ts";

/**
 * Contracts that live in server components and JSX, which cannot be imported here.
 *
 * These read the source. That is a weaker kind of test than exercising a function and
 * it is used deliberately narrowly: each one guards a decision that is easy to undo by
 * accident and whose failure is silent — an action drifting into a filter, a link
 * losing its preselection, a new list reaching for the capped reader.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the Trades account control is a filter", () => {
  const filters = read("components/app/TradeFilters.tsx");

  it("offers all accounts and the trader's own, and nothing else", () => {
    assert.equal(filters.includes(">All accounts<"), true);
    assert.equal(filters.includes("accounts.map"), true);
  });

  /*
   * An action inside a filter is a trap: choosing it navigates away from a list the
   * trader was narrowing. Creating an account belongs to the entry form, not here.
   */
  it("never offers creating one", () => {
    assert.equal(/add account/i.test(filters), false);
    assert.equal(filters.includes("/app/accounts/new"), false);
  });

  it("submits as a GET form, so a filtered view stays a URL", () => {
    assert.equal(filters.includes('method="get"'), true);
    assert.equal(filters.includes('action="/app/trades"'), true);
  });

  it("does not carry a page cursor, so changing a filter starts again", () => {
    // The prose explains why; what matters is that no field submits one.
    assert.equal(/name="(after|cursor)"/.test(filters), false);
    assert.equal(filters.includes("type=\"hidden\""), false);
  });
});

describe("adding an account from the trade form", () => {
  const form = read("components/app/TradeForm.tsx");

  it("is a button, not an option in the account select", () => {
    const select = form.slice(form.indexOf('id="accountId"'), form.indexOf("Add account"));
    assert.equal(select.includes("<option"), true);
    // No option whose value is an instruction rather than an account.
    assert.equal(/value="__add|value="new"/.test(select), false);
    assert.equal(form.includes('type="button"\n              onClick={leaveToAddAccount}'), true);
  });

  it("carries the intent as the one recognised literal", () => {
    assert.equal(form.includes("/app/accounts/new?next=${TRADE_INTENT}"), true);
  });

  it("saves the draft before leaving, and never writes a trade", () => {
    assert.equal(form.includes("saveTradeDraft("), true);
    assert.equal(form.includes("createTrade"), false);
  });

  it("keeps the account selector showing owned accounts only", () => {
    assert.equal(form.includes("accounts.map((candidate)"), true);
  });
});

describe("the checkbox is drawn in Vertsai's own materials", () => {
  const control = read("components/ui/Checkbox.tsx");

  /*
   * The native control is painted by the OS and only tinted once checked, so a dark UI
   * gets a bright white square. Stripping the appearance is what lets it be drawn from
   * Vertsai's own tokens.
   */
  it("draws itself rather than using the operating system's control", () => {
    assert.equal(control.includes("appearance-none"), true);
  });

  it("uses existing tokens and introduces no new colour", () => {
    for (const token of ["border-line-strong", "checked:bg-accent", "after:border-bg"]) {
      assert.equal(control.includes(token), true, token);
    }
    assert.equal(/#[0-9a-f]{3,8}\b|rgb\(/i.test(control), false);
  });

  it("keeps a partial state, for a select-all over a page", () => {
    assert.equal(control.includes("indeterminate:bg-accent"), true);
    assert.equal(control.includes("indeterminate:before:opacity-100"), true);
    assert.equal(control.includes("indeterminate:after:opacity-0"), true);
  });

  it("keeps the mark visible when checked", () => {
    assert.equal(control.includes("checked:after:opacity-100"), true);
    assert.equal(control.includes("after:content-['']"), true);
  });

  it("cannot be turned into something that is not a checkbox", () => {
    // type is applied after the spread, so a caller's type prop cannot win.
    assert.match(control, /\{\.\.\.props\}\s+type="checkbox"/);
  });

  /* One definition, so the table and the two forms cannot drift apart. */
  it("is the only checkbox styling in the product", () => {
    for (const file of ["components/app/TradeTable.tsx", "components/app/TradeForm.tsx"]) {
      const source = read(file);
      assert.equal(source.includes("accent-accent"), false, `${file} still styles natively`);
      assert.equal(source.includes('from "@/components/ui/Checkbox"'), true, file);
      assert.equal(source.includes('type="checkbox"'), false, `${file} still hand-rolls one`);
    }
    /*
     * Add/Edit account (redesign 4w, 2026-10-14) draws its markets as choice cards: the native
     * checkbox is only visually hidden inside the card's label, never styled as a checkbox.
     */
    const account = read("components/app/AccountForm.tsx");
    assert.equal(account.includes("accent-accent"), false, "AccountForm still styles natively");
    for (const at of [...account.matchAll(/type="checkbox"/gu)].map((m) => m.index!)) {
      const input = account.slice(at, account.indexOf("/>", at));
      assert.match(input, /className="sr-only"/u, "a checkbox in AccountForm is only the card's hidden input");
    }
  });
});

describe("the selection checkbox sits in its row correctly", () => {
  const table = read("components/app/TradeTable.tsx");

  /*
   * The enlarged hit area is a <label>, which the row's interactive check already
   * recognises — so clicking anywhere near the box toggles instead of opening the trade.
   */
  it("wraps the box in a label, so its hit area cannot open the trade", () => {
    assert.equal(table.includes("<label className={`${CHECKBOX_CELL}"), true);
    assert.equal(ROW_INTERACTIVE_SELECTOR.includes("label"), true);
    assert.equal(ROW_INTERACTIVE_SELECTOR.includes("input"), true);
  });

  /* align-top pinned the box to the top of a two-line row. */
  it("centres the box against the row rather than pinning it to the top", () => {
    assert.equal(table.includes("align-top"), false);
    assert.equal((table.match(/align-middle/g) ?? []).length, 2);
    assert.equal(table.includes("items-center"), true);
  });

  /*
   * Two padding utilities on one element would leave the winner to the order of the
   * compiled stylesheet, not this file — so the shared part carries no vertical padding
   * and each site states its own.
   */
  it("does not set vertical padding twice on the same element", () => {
    const shared = table.slice(table.indexOf("const CHECKBOX_CELL"), table.indexOf("export interface"));
    assert.equal(/\bpy-/.test(shared), false);
    assert.equal(table.includes("${CHECKBOX_CELL} py-3`"), true);
    assert.equal(table.includes("${CHECKBOX_CELL} py-3.5`"), true);
  });

  it("still renders one checkbox per row and one in the header", () => {
    assert.equal((table.match(/<Checkbox/g) ?? []).length, 2);
    assert.equal(table.includes('scope="col"'), true);
  });

  it("keeps the accessible name on each box", () => {
    assert.equal(table.includes("aria-label={`Select the ${trade.direction}"), true);
    assert.equal(table.includes("Select every trade on this page"), true);
  });
});

describe("the account overview keeps its Phase 3 links", () => {
  const overview = read("app/app/accounts/[accountId]/page.tsx");

  it("adds a trade with the account already chosen", () => {
    assert.equal(overview.includes("/app/trades/new?account=${account.id}"), true);
  });

  it("views all trades filtered to the account", () => {
    const pro = read("components/app/AccountPro.tsx");
    assert.equal(pro.includes("/app/trades?account=${accountId}"), true);
  });

  /*
   * The point was never that it share a table — it is that it not re-implement reading
   * trades. The overview now draws its five rows itself, at a size and weight the Trades
   * workspace has no reason to carry, but the rows still come from the shared reader.
   */
  it("does not list trades with its own query", () => {
    assert.equal(overview.includes("listTradePage"), true);
    assert.equal(overview.includes("AccountRecentTrades"), true);
    assert.equal(overview.includes("getAdminDb"), false, "no Firestore query of its own");
    assert.equal(overview.includes("listTrades("), false);
  });
});

describe("add trade still accepts a preselected account", () => {
  const page = read("app/app/trades/new/page.tsx");

  it("reads the account from the query string", () => {
    assert.equal(page.includes("params.account"), true);
  });

  /* The parameter is a convenience; ownership is resolved under the session uid. */
  it("re-resolves it against the caller's own accounts", () => {
    assert.equal(page.includes("listAccounts(user.uid)"), true);
    assert.equal(page.includes("accounts.find((account) => account.id === requested)"), true);
  });

  it("sends a trader with no account to create one, not into the form", () => {
    assert.equal(page.includes("/app/accounts/new?next=trade"), true);
  });

  it("keeps one stable create attempt across reloads", () => {
    assert.equal(page.includes("isTradeCreateRequestId(requestedAttempt)"), true);
    assert.equal(page.includes(": randomUUID()"), true);
    assert.equal(page.includes("createRequestId={attempt}"), true);
  });

  it("renders in one navigation and records that attempt in the current history entry", () => {
    const form = read("components/app/TradeForm.tsx");

    assert.equal(page.includes("redirect(`/app/trades/new?"), false);
    assert.equal(form.includes("window.history.replaceState("), true);
    assert.equal(form.includes('query.set("attempt", createRequestId)'), true);
    assert.equal(form.includes("router.replace("), false);
    assert.equal(form.includes("router.push(`/app/trades/new"), false);
  });
});

describe("Add Trade save completion", () => {
  const form = read("components/app/TradeForm.tsx");
  const actions = read("app/app/trades/actions.ts");
  const detail = read("app/app/trades/[tradeId]/page.tsx");
  const completion = read("components/app/TradeDraftCompletion.tsx");
  const repository = read("lib/firestore/trades.ts");

  it("shows and locks the one submission until the Server Action redirects", () => {
    assert.equal(form.includes('aria-busy={pending}'), true);
    assert.equal(form.includes('disabled={pending}'), true);
    assert.equal(form.includes('"Saving…"'), true);
    assert.equal(form.includes("router.replace(state.destination)"), false);
    assert.equal(form.includes("state.createdTradeId"), false);
    assert.equal(form.includes("recoveryCache.current?.signature === signature"), true);
  });

  it("keeps entered values controlled when React resets a Server Action form", () => {
    assert.equal(form.includes("defaultValue="), false);
    for (const setter of [
      "setSymbol",
      "setSimple",
      "setInstrument",
      "setFills",
      "setFees",
    ]) {
      assert.equal(form.includes(setter), true, setter);
    }
    assert.equal(form.includes("setNotes"),false);
    assert.equal(form.includes('name="notes"'),false);
  });

  it("autosaves edits and resumes the active browser-session draft", () => {
    assert.equal(form.includes("saveTradeSubmissionDraft(createRequestId, currentDraft)"), true);
    assert.equal(form.includes("readActiveTradeSubmissionRequestId()"), true);
    assert.match(form, /onChange=\{\(event\) => \{[\s\S]*setDirty\(true\)/);
    assert.equal(form.includes('if (dirty && mode === "create" && createRequestId)'), true);
  });

  it("redirects from the successful Server Action itself after repository success", () => {
    assert.equal(actions.includes("tradeId = await createTrade(uid, result.input, requestId)"), true);
    assert.equal(actions.includes("redirect("), true);
    assert.equal(actions.includes("`/app/trades/${tradeId}?saved=1&attempt=${requestId}"), true);
  });

  it("clears only the confirmed attempt after its Trade detail page arrives", () => {
    assert.equal(detail.includes("<TradeDraftCompletion requestId={completedRequest}"), true);
    assert.equal(
      detail.includes("trade.id === tradeIdForCreateRequest(completedAttempt)"),
      true,
    );
    assert.equal(completion.includes("clearTradeSubmissionDraft(requestId)"), true);
  });

  it("recognises a committed retry before creating and never trusts a caller uid", () => {
    assert.equal(actions.includes("getTradeForCreateRequest(uid, requestId)"), true);
    assert.equal(actions.includes("createTrade(uid, result.input, requestId)"), true);
    assert.equal(repository.includes("transaction.get(ref)"), true);
    assert.equal(repository.includes("if (existing.exists)"), true);
    assert.equal(/formData.*uid|text\(formData, ["']uid/.test(actions), false);
  });

  it("keeps failures on the form as a visible actionable alert", () => {
    assert.equal(form.includes('role="alert"'), true);
    assert.equal(form.includes('ref={messageRef}'), true);
    assert.equal(form.includes('border-error/50 bg-error/[0.06]'), true);
    assert.equal(actions.includes("return { errors: {}, message: describeSaveFailure(error) }"), true);
  });

  it("renders validation failures through the shared field error treatment", () => {
    for (const field of ["accountId", "market", "symbol", "entryDate", "entryPrice", "fees"]) {
      assert.equal(form.includes(`error={error("${field}")}`), true, field);
    }
    assert.equal(form.includes('aria-describedby={describedBy}'), true);
    assert.equal(form.includes('aria-invalid={ariaInvalid ??'), true);
  });
});

describe("Trade field-validation presentation", () => {
  const form = read("components/app/TradeForm.tsx");
  const actions = read("app/app/trades/actions.ts");
  const addPage = read("app/app/trades/new/page.tsx");
  const editPage = read("app/app/trades/[tradeId]/edit/page.tsx");

  it("uses the same server error map and form for Add and Edit", () => {
    assert.equal(
      actions.match(/if \(!result\.ok\) return \{ errors: result\.errors, message: result\.message \};/g)?.length,
      2,
    );
    for (const page of [addPage, editPage]) assert.match(page, /<TradeForm/);
    assert.match(addPage, /action=\{createTradeAction\}/);
    assert.match(editPage, /action=\{updateWithId\}/);
  });

  it("submits missing values to the shared validation path and preserves controlled values", () => {
    assert.match(form, /<form[\s\S]*noValidate/);
    assert.equal(form.includes("defaultValue="), false);
    assert.match(form, /const \[simple, setSimple\] = useState/);
    assert.match(form, /const \[fills, setFills\] = useState/);
  });

  it("maps each dynamic fill error to the exact row control and inline message", () => {
    assert.match(form, /function fillErrorKey\(index: number, field: FillErrorField\)/);
    assert.match(form, /return `fills\.\$\{index\}\.\$\{field\}`/);
    assert.match(form, /data-error-key=\{fillErrorKey\(index, "quantity"\)\}/);
    assert.match(form, /aria-invalid=\{invalid\("quantity"\) \? true : undefined\}/);
    assert.match(form, /aria-describedby=\{describedBy\("quantity"\)\}/);
    assert.match(form, /id=\{fillErrorId\(index, item\.field\)\}/);
    assert.match(form, /Execution \{index \+ 1\}:/);
    assert.match(form, /\{item\.label\}: \{item\.message\}/);
  });

  it("uses an unambiguous error border instead of competing plain border colours", () => {
    const control = /const FILL_CONTROL =([\s\S]*?)const FILL_INPUT/.exec(form)?.[1] ?? "";
    assert.equal(control.includes("border-line"), false);
    assert.match(form, /const FILL_INVALID_BORDER = "border-error hover:border-error focus:border-error"/);
    assert.match(form, /invalid\(field\) \? FILL_INVALID_BORDER : FILL_VALID_BORDER/);
    assert.match(
      form,
      /invalid\("side"\)[\s\S]*?"border-error peer-hover:border-error peer-focus-visible:border-error"/,
    );
  });

  it("focuses the first invalid control and clears only stale errors as values change", () => {
    assert.match(form, /querySelector<HTMLElement>\([\s\S]*aria-invalid/);
    assert.match(form, /invalid\.focus\(\{ preventScroll: true \}\)/);
    assert.match(
      form,
      /invalid\.scrollIntoView\(\{ behavior: "smooth", block: "center", inline: "center" \}\)/,
    );
    assert.match(form, /control\.dataset\.errorKey \?\? control\.name/);
    assert.match(form, /if \(key\) dismissError\(key\)/);
    assert.match(form, /state\.message === "Check the highlighted fields\." && !hasFieldErrors/);
  });
});

/**
 * listTrades() has a hard 200-record cap and no cursor. It is fine for a bounded slice
 * and wrong for anything a trader reads as their history, so nothing that renders a
 * list may reach for it.
 */
describe("history is only ever read through the paged reader", () => {
  function sources(dir: string, found: string[] = []): string[] {
    for (const entry of readdirSync(join(root, dir))) {
      const rel = join(dir, entry);
      if (statSync(join(root, rel)).isDirectory()) sources(rel, found);
      else if (/\.tsx?$/.test(entry)) found.push(rel);
    }
    return found;
  }

  it("is not called by any page or component", () => {
    const offenders = [...sources("app"), ...sources("components")].filter((file) =>
      /\blistTrades\s*\(/.test(read(file)),
    );
    assert.deepEqual(offenders, []);
  });

  it("and the paged reader is what they use instead", () => {
    for (const file of ["app/app/trades/page.tsx", "app/app/accounts/[accountId]/page.tsx", "app/app/(home)/page.tsx"]) {
      assert.equal(read(file).includes(file === "app/app/trades/page.tsx" ? "listTradesView" : "listTradePage"), true, file);
    }
  });

  it("keeps the query filters and the cursor check in step", () => {
    const repo = read("lib/firestore/trades.ts");
    const query = repo.slice(repo.indexOf("export interface TradeQuery"), repo.indexOf("}", repo.indexOf("export interface TradeQuery")));
    const matches = repo.slice(repo.indexOf("function matchesQuery"), repo.indexOf("/**", repo.indexOf("function matchesQuery")));

    for (const field of ["accountId", "capitalKind", "market", "status", "fromTradingDay", "toTradingDay"]) {
      assert.equal(query.includes(`${field}?:`), true, `TradeQuery.${field}`);
      assert.equal(matches.includes(`query.${field}`), true, `matchesQuery misses ${field}`);
    }
  });
});

/*
 * The Every Fill interface. Three things a trader kept having to work out for
 * themselves: what an execution is called in their market, what it did to the position,
 * and — literally — what date it happened on, which the old six-column grid clipped.
 */
describe("recording every fill", () => {
  const form = read("components/app/TradeForm.tsx");

  it("asks which shape the record should take, rather than naming two", () => {
    assert.match(form, /How do you want to enter this trade\?/);
    assert.match(form, /Simple — In and out/);
    assert.match(form, /Detailed — Every fill/);
    assert.match(form, /One entry and one exit\./);
    // The detailed description is the market's own, so options are not told to "buy".
    assert.match(form, /describeExecutions\(isMarket\(market\) \? market : null\)/);
    assert.match(form, /aria-pressed=\{entryMode === value\}/);
  });

  it("presents the executions as one section, not a numbered pile", () => {
    assert.match(form, /Fills\s*\n\s*<\/SectionLabel>/);
    assert.equal(form.includes("Fill {index + 1}"), false, "the visible numbering is gone");
    // Kept where it was actually doing work: naming the group for a screen reader.
    assert.match(form, /aria-label=\{`Execution \$\{index \+ 1\}`\}/);
    assert.match(form, /role="group"/);
    assert.match(form, /Add a fill/);
  });

  it("names the action in the market's language and derives what it did", () => {
    assert.match(form, /const steps = walkFills\(fills\);/);
    assert.match(form, /const \[buyAction, sellAction\] = executionActions\(market, step\.before\);/);
    assert.match(form, /POSITION_EFFECT_LABELS\[step\.effect\]/);

    // Only ever two options, and their values are the two sides that are stored. The
    // row shows the code, because "Buy to Open (BTO)" is most of a column and BTO is
    // what is on the statement; the full wording stays as the option's title.
    assert.match(form, /\[buyAction, sellAction\]\.map\(\(action\) => \(/);
    assert.match(form, /<option key=\{action\.side\} value=\{action\.side\} title=\{action\.label\}>/);
    assert.match(form, /\{action\.code \?\? action\.label\}/);
    assert.equal(/<option value="buy">/.test(form), false, "the hard-coded pair is gone");

    // The effect is shown, never asked for.
    for (const asked of ['value="opened"', 'value="added"', 'value="reduced"', 'value="closed"']) {
      assert.equal(form.includes(asked), false, `${asked} must be derived, not chosen`);
    }
  });

  /*
   * The density correction. One card per fill is fine for the three-fill trade it was
   * designed against and unusable for the fifty-fill one a scalper has — forty rows of
   * chrome between the first execution and the last.
   */
  /*
   * The density correction, and then the correction to the correction.
   *
   * The first attempt put eight columns behind an `lg:` breakpoint, so one execution per
   * row existed only above a 1024px CSS viewport — a laptop at 125% browser zoom fell
   * back to four columns with a label above every cell, which is the vertical stack the
   * whole change was meant to remove. A ledger must not change shape because somebody
   * zoomed in.
   */
  it("is one execution per row at every width, not above a breakpoint", () => {
    const fills = form.slice(form.indexOf("const FILL_COLUMNS"), form.indexOf("Add a fill"));

    // A real table: the columns line up because the element does that, not because two
    // grid templates were kept in agreement by hand.
    assert.match(fills, /<table className="w-full min-w-\[[\d.]+rem\] table-fixed border-collapse">/);
    assert.match(fills, /<thead>/);
    assert.match(fills, /<tbody className="divide-line\/70 divide-y">/);
    assert.match(fills, /scope="col"/);

    // When it runs out of room it scrolls sideways, as the Trades table already does.
    assert.match(fills, /className="border-line min-w-0 max-w-full overflow-x-auto rounded-xl border"/);

    // No responsive variant may decide how many columns an execution has.
    for (const variant of ["sm:grid-cols", "md:grid-cols", "lg:grid-cols", "lg:hidden", "lg:grid"]) {
      assert.equal(fills.includes(variant), false, `${variant} must not gate the row shape`);
    }
  });

  it("states the column names once", () => {
    const fills = form.slice(form.indexOf("const FILL_COLUMNS"), form.indexOf("Add a fill"));

    assert.match(fills, /FILL_COLUMNS\.map\(\(column\) => \(/);
    assert.equal(fills.match(/<th\b/g)?.length, 1, "one th, mapped over the columns");
    // And nothing repeats them per row.
    assert.equal(fills.includes("lg:hidden"), false);
    assert.equal(fills.includes("<Field"), false, "a labelled Field per input is the old shape");
  });

  it("keeps the row a row: no cards, no tall inputs, no disclosure", () => {
    const fills = form.slice(form.indexOf("const FILL_COLUMNS"), form.indexOf("Add a fill"));

    assert.match(fills, /const FILL_CONTROL =\n\s+"h-8 w-full min-w-0 rounded-lg border text-small/);
    assert.equal(/bg-surface\/60 rounded-xl border p-4/.test(fills), false, "the per-fill card is gone");
    assert.match(fills, /className="hover:bg-surface\/40 transition-colors duration-150"/);

    // Editable in place: nothing between the trader and a mistyped price.
    for (const indirection of ["<details", "<dialog", "Modal", "accordion"]) {
      assert.equal(fills.includes(indirection), false, indirection);
    }
    assert.match(fills, /onChange=\{\(event\) => setFill\(index, \{ price: event\.target\.value \}\)\}/);

    // Add fill sits directly beneath the list.
    assert.ok(fills.indexOf("</table>") < fills.indexOf("setFills((current) => [...current, { ...EMPTY_FILL }])"));
  });

  it("sizes the columns by what they hold, with room for a whole date and time", () => {
    const fills = form.slice(form.indexOf("const FILL_COLUMNS"), form.indexOf("Add a fill"));

    const widths = [...fills.matchAll(/key: "(\w+)", label: "([^"]+)", width: "w-\[([\d.]+)rem\]"/g)];
    assert.deepEqual(
      widths.map((match) => match[1]),
      ["side", "quantity", "price", "date", "time", "fee", "effect", "remove"],
      "the reading order is action, size, price, date, time, fee, effect, remove",
    );

    const rem = Object.fromEntries(widths.map((match) => [match[1], Number(match[3])]));
    // Not equal widths, and the two that must show a whole value get the most room.
    assert.ok(rem.date > rem.price * 2, "a date needs more room than a price");
    assert.ok(rem.time > rem.fee, "a time needs more room than a fee");
    assert.ok(rem.date >= 10 && rem.time >= 8, "YYYY-MM-DD and a 12-hour time must fit");
    assert.ok(rem.remove < 3, "remove is a small control at the far right");

    /*
     * The control, not the column.
     *
     * Widening the column alone did not fix this and could not: the extra pixels went to
     * the select's box while its text still ran to the same right edge, under the native
     * chevron. So this measures what is actually left for the word — the column, less the
     * cell's padding, less the select's own — and requires the right padding to be the
     * larger of the two, which is what holds the text clear of the arrow.
     */
    const pad = (cls: string, side: "l" | "r") => {
      const both = new RegExp(`\\bpx-(\\d+(?:\\.\\d+)?)\\b`).exec(cls);
      const one = new RegExp(`\\bp${side}-(\\d+(?:\\.\\d+)?)\\b`).exec(cls);
      return Number(one?.[1] ?? both?.[1] ?? 0) * 0.25;
    };

    const selectFaceClass = /const FILL_SELECT_FACE =\n\s+`\$\{FILL_CONTROL\} ([^`]+)`/.exec(fills)?.[1];
    assert.ok(selectFaceClass, "the visible action face must retain its own padding");
    const cellPad = 2 * 0.5; // the td's px-2, both sides

    const left = pad(selectFaceClass, "l");
    const right = pad(selectFaceClass, "r");
    assert.ok(
      right >= left + 1,
      `the select's right padding (${right}rem) must clear the chevron, left is ${left}rem`,
    );

    const usable = rem.side - cellPad - left - right;
    assert.ok(
      usable * 16 >= 48,
      `only ${usable * 16}px is left for the action text; "Sell" and "STC" need ~30px plus room`,
    );

    // And the text inputs keep the tighter padding, which is right for them.
    assert.match(fills, /const FILL_INPUT = `\$\{FILL_CONTROL\} px-2`;/);

    /*
     * The declared minimum must actually cover the columns, or table-fixed squeezes them
     * back. Read from the source rather than restated, so the two cannot drift apart.
     */
    const declared = Number(/min-w-\[([\d.]+)rem\]/.exec(fills)?.[1]);
    const total = Object.values(rem).reduce((sum, value) => sum + value, 0);
    assert.equal(total, declared, `columns total ${total}rem, table declares ${declared}rem`);

    // And it still fits the max-w-3xl form, so desktop gets no horizontal scrollbar.
    assert.ok(declared * 16 <= 766, `${declared}rem does not fit the 768px form`);
  });

  it("keeps Safari's native closed-select chrome out of the visible action face", () => {
    const fills = form.slice(form.indexOf("const FILL_COLUMNS"), form.indexOf("Add a fill"));
    const actionCellStart = fills.indexOf('<td className="px-2 py-1.5 align-middle">');
    const actionCell = fills.slice(actionCellStart, fills.indexOf("</td>", actionCellStart));

    // This remains a real select and the full interaction target. Its closed rendering
    // is transparent because Safari has painted native chrome despite appearance-none.
    assert.match(actionCell, /<div className="relative">/);
    assert.match(actionCell, /<select[\s\S]*className=\{FILL_SELECT\}/);
    assert.match(actionCell, /<option key=\{action\.side\}/);
    assert.match(
      fills,
      /const FILL_SELECT =\n\s+"peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"/,
    );

    // The face cannot intercept a click and is absent from the accessibility tree. It
    // owns both the selected text and the one visible indicator on the right.
    assert.match(actionCell, /aria-hidden="true"/);
    assert.match(actionCell, /className=\{cn\(\s*FILL_SELECT_FACE/);
    assert.match(actionCell, /selectedAction\?\.code \?\? selectedAction\?\.label/);
    assert.match(actionCell, /<ChevronDown/);
    assert.match(
      actionCell,
      /className="text-faint absolute top-1\/2 right-2 size-3\.5 -translate-y-1\/2"/,
    );
    assert.match(fills, /FILL_SELECT_FACE[\s\S]*pointer-events-none/);
    assert.match(fills, /peer-focus-visible:outline-2/);

    // Fix the closed rendering itself; do not make the ledger wider to compensate.
    assert.match(fills, /key: "side", label: "Action", width: "w-\[7\.5rem\]"/);
    assert.match(fills, /min-w-\[47\.5rem\]/);
  });

  it("changes nothing about how a date is stored or read", () => {
    assert.match(form, /type="date"/);
    assert.match(form, /setFill\(index, \{ date: event\.target\.value \}\)/);
  });
});

/*
 * "This is clickable" is one decision, made once.
 *
 * Tailwind v3 gave buttons a pointer cursor and v4's preflight deliberately does not, so
 * every button in the product was drawing an arrow until the base layer put it back.
 */
describe("controls look like controls", () => {
  const css = read("app/globals.css");
  const button = read("components/ui/Button.tsx");

  it("gives every enabled button a pointer, in one place", () => {
    assert.match(css, /button:not\(:disabled\),/);
    assert.match(css, /\[role="button"\]:not\(button\):not\(\[aria-disabled="true"\]\)/);
    assert.match(css, /label:has\(> input\[type="radio"\]:not\(:disabled\), > input\[type="checkbox"\]:not\(:disabled\)\)/);
    assert.match(css, /cursor: pointer;/);

    // Scoped past disabled ones, so a disabled control still says so.
    assert.match(button, /inline-flex cursor-pointer/);
    assert.match(button, /disabled:cursor-not-allowed/);
  });

  it("keeps the keyboard's focus ring global rather than per-control", () => {
    assert.match(css, /:focus-visible \{\n\s*outline: 2px solid var\(--color-accent\);/);
    assert.match(css, /outline-offset: 2px;/);
  });

  /*
   * A DashPanel is bg-surface, so a secondary button inside one that hovered to
   * bg-surface changed nothing at all — which is most of the secondary buttons in the
   * product.
   */
  it("gives the secondary button a hover that is visible on a panel", () => {
    assert.match(button, /secondary: "border border-line-strong text-text hover:bg-surface-raised"/);
    assert.equal(
      /hover:bg-surface"/.test(button),
      false,
      "hovering to the colour underneath is not a hover state",
    );
  });
});
