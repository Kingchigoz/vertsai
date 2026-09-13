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
    for (const file of [
      "components/app/TradeTable.tsx",
      "components/app/TradeForm.tsx",
      "components/app/AccountForm.tsx",
    ]) {
      const source = read(file);
      assert.equal(source.includes("accent-accent"), false, `${file} still styles natively`);
      assert.equal(source.includes('from "@/components/ui/Checkbox"'), true, file);
      assert.equal(source.includes('type="checkbox"'), false, `${file} still hand-rolls one`);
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
    assert.equal(overview.includes("/app/trades?account=${account.id}"), true);
  });

  it("does not list trades with its own query", () => {
    assert.equal(overview.includes("listTradePage"), true);
    assert.equal(overview.includes("TradeTable"), true);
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
    assert.equal(page.includes("isTradeCreateRequestId(attempt)"), true);
    assert.equal(page.includes("new URLSearchParams({ attempt: randomUUID() })"), true);
    assert.equal(page.includes("createRequestId={attempt}"), true);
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
      "setNotes",
    ]) {
      assert.equal(form.includes(setter), true, setter);
    }
  });

  it("autosaves edits and resumes the active browser-session draft", () => {
    assert.equal(form.includes("saveTradeSubmissionDraft(createRequestId, currentDraft)"), true);
    assert.equal(form.includes("readActiveTradeSubmissionRequestId()"), true);
    assert.equal(form.includes('onChange={() => setDirty(true)}'), true);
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
    for (const file of ["app/app/trades/page.tsx", "app/app/accounts/[accountId]/page.tsx", "app/app/page.tsx"]) {
      assert.equal(read(file).includes("listTradePage"), true, file);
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
