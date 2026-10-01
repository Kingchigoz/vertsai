import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

import { hasTab, overviewMode, tabAfterSwitch, tabsFor } from "../app/app/finance/finance-tabs.ts";
import { categoriesFor } from "../lib/trading/finance.ts";

/*
 * Finance follows the selected account's kind. An evaluation is a challenge, a funded
 * account receives payouts, and a personal account is the trader's own capital — so each
 * has its own tabs, an invalid tab is never rendered, and an account with no records is an
 * empty account inside the workspace rather than a trip back to the first-run screen.
 */
describe("Finance tabs by kind of account", () => {
  it("gives each kind of account exactly its own tabs", () => {
    // An evaluation keeps Payouts and Allocation as guidance toward the funded account it leads to.
    assert.deepEqual(tabsFor("evaluation"), ["overview", "transactions", "evaluations", "payouts", "allocation"]);
    assert.deepEqual(tabsFor("funded"), ["overview", "transactions", "payouts", "allocation"]);
    assert.deepEqual(tabsFor("cash"), ["overview", "transactions", "withdrawals", "allocation"]);
  });

  it("treats the tabs an account does not have as invalid", () => {
    assert.equal(hasTab("cash", "payouts"), false);
    assert.equal(hasTab("cash", "evaluations"), false);
    assert.equal(hasTab("funded", "evaluations"), false);
    assert.equal(hasTab("funded", "withdrawals"), false);
    assert.equal(hasTab("evaluation", "withdrawals"), false);
    assert.equal(hasTab("cash", "payouts"), false, "a personal account never shows a firm's payouts");
    // A personal account allocates its withdrawals.
    assert.equal(hasTab("cash", "withdrawals"), true);
    assert.equal(hasTab("cash", "allocation"), true);
    for (const kind of ["cash", "funded", "evaluation"] as const) {
      assert.equal(hasTab(kind, "overview"), true, `${kind} always has Overview, so a redirect there cannot loop`);
      assert.equal(hasTab(kind, "transactions"), true, `${kind} always has Transactions`);
    }
  });

  it("keeps the tab when switching account if the next account has it, otherwise lands on Overview", () => {
    assert.equal(tabAfterSwitch("transactions", "evaluation"), "transactions");
    assert.equal(tabAfterSwitch("payouts", "evaluation"), "payouts");
    assert.equal(tabAfterSwitch("payouts", "funded"), "payouts");
    assert.equal(tabAfterSwitch("evaluations", "funded"), "overview");
    assert.equal(tabAfterSwitch("allocation", "cash"), "allocation");
    assert.equal(tabAfterSwitch("allocation", "evaluation"), "allocation");
    assert.equal(tabAfterSwitch("evaluations", "cash"), "overview");
    assert.equal(tabAfterSwitch("withdrawals", "funded"), "overview");
    assert.equal(tabAfterSwitch("payouts", "cash"), "overview");
  });
});

describe("what Finance Overview shows", () => {
  it("keeps a trader who has started Finance inside the workspace on an empty account", () => {
    // Funded with records -> an evaluation or personal account with none: an empty account, not the first-run.
    assert.equal(overviewMode({ accountHasRecords: false, anyAccountHasRecords: true }), "empty-account");
    // The account has records: the workspace.
    assert.equal(overviewMode({ accountHasRecords: true, anyAccountHasRecords: true }), "workspace");
  });

  it("shows the illustrated first-run only to a trader with no Finance record on any account", () => {
    assert.equal(overviewMode({ accountHasRecords: false, anyAccountHasRecords: false }), "first-run");
  });
});

describe("Finance tab pages", () => {
  const callsRequireTab = (path: string) => {
    const source = readFileSync(new URL(`../app/app/finance/${path}`, import.meta.url), "utf8");
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const tabs: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText() === "requireTab") {
        const arg = node.arguments[1];
        if (arg && ts.isStringLiteral(arg)) tabs.push(arg.text);
      }
      node.forEachChild(visit);
    };
    visit(file);
    return tabs;
  };

  it("guards each account-specific tab so it is never rendered for the wrong account", () => {
    assert.deepEqual(callsRequireTab("payouts/page.tsx"), ["payouts"]);
    assert.deepEqual(callsRequireTab("allocation/page.tsx"), ["allocation"]);
    assert.deepEqual(callsRequireTab("evaluations/page.tsx"), ["evaluations"]);
    assert.deepEqual(callsRequireTab("withdrawals/page.tsx"), ["withdrawals"]);
  });

  it("renders Payouts and Allocation on an evaluation as a funded-only explanation, never the real screens", () => {
    const payouts = readFileSync(new URL("../app/app/finance/payouts/page.tsx", import.meta.url), "utf8");
    const allocation = readFileSync(new URL("../app/app/finance/allocation/page.tsx", import.meta.url), "utf8");
    // The guard comes before any data is loaded, so nothing payout-shaped is rendered or offered.
    assert.ok(payouts.indexOf("if (!acceptsPayouts(account))") < payouts.indexOf("loadFinance(ctx)"));
    assert.match(payouts, /An evaluation does not pay out\. Payouts are recorded on the funded account it leads to\./);
    assert.ok(allocation.indexOf('if (account.capitalKind === "evaluation")') < allocation.indexOf("loadFinance(ctx)"));
    assert.match(allocation, /Only funded accounts receive payouts/);
  });
});

/** One top-level function or const of a .tsx file, as source text. */
function declaration(path: string, name: string): string {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement.getText();
    if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((d) => d.name.getText() === name)) return statement.getText();
  }
  throw new Error(`${name} not found in ${path}`);
}

describe("switching between accounts never returns an active trader to the first-run", () => {
  it("lands each switch inside the workspace with the next account's own tabs", () => {
    // Funded populated -> Evaluation empty -> Funded -> Personal empty -> Personal populated -> Evaluation -> Personal.
    const path: ["evaluation" | "funded" | "cash", boolean][] = [
      ["funded", true], ["evaluation", false], ["funded", true], ["cash", false], ["cash", true], ["evaluation", false], ["cash", true],
    ];
    let tab: Parameters<typeof tabAfterSwitch>[0] = "overview";
    for (const [kind, hasRecords] of path) {
      tab = tabAfterSwitch(tab, kind);
      assert.ok(hasTab(kind, tab));
      assert.notEqual(overviewMode({ accountHasRecords: hasRecords, anyAccountHasRecords: true }), "first-run");
    }
  });
});

describe("a personal Overview speaks of capital, never of payouts or profit", () => {
  const personal = ["PersonalFigures", "WithdrawalsPanel", "ExpensesPanel"].map((name) => declaration("app/app/finance/page.tsx", name));

  it("names its figures Deposited, Withdrawn, Expenses and Net cash flow", () => {
    const figures = personal[0];
    for (const label of ["Deposited", "Withdrawn", "Expenses", "Net cash flow"]) assert.match(figures, new RegExp(`label="${label}"`));
    assert.match(figures, /Not trading P&L\./);
    // Net cash flow is cash movement: never coloured as a gain or a loss.
    assert.doesNotMatch(figures, /tone=/);
  });

  it("uses none of the words that would make a deposit income or a withdrawal profit", () => {
    for (const source of personal) {
      assert.doesNotMatch(source, /[Pp]ayout|[Pp]rofit|Money in|Money out|Net result|[Tt]rading return|ROI/);
      // P&L appears only to say what net cash flow is not.
      for (const match of source.matchAll(/P&L/g)) assert.equal(source.slice(match.index! - 12, match.index), "Not trading ");
    }
  });

  it("draws a deposit in the neutral slate, never the loss red", () => {
    const charts = readFileSync(new URL("../components/app/finance/FinanceCharts.tsx", import.meta.url), "utf8");
    assert.match(charts, /const DEPOSIT_COLOR = "var\(--fin-other\)";/);
    assert.match(charts, /const EXPENSE_COLOR = "var\(--color-error\)";/);
  });

  it("says withdrawal, not payout, when a personal account has nothing allocated", () => {
    const summary = declaration("app/app/finance/page.tsx", "AllocationSummary");
    assert.match(summary, /No allocated \$\{noun\}s in this period/);
    assert.match(summary, /Completed withdrawals appear in Allocation/);
  });
});

describe("recording a deposit", () => {
  it("groups every personal category, keeping a deposit with withdrawals and apart from expenses", () => {
    const groups = declaration("components/app/finance/EntryForm.tsx", "PERSONAL_GROUPS");
    const listed = [...groups.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    assert.deepEqual([...listed].sort(), [...categoriesFor("cash")].sort(), "each personal category appears exactly once");
    assert.match(groups, /label: "Your capital", categories: \["deposit", "withdrawal"\]/);
  });

  it("starts a new personal account with a deposit", () => {
    const first = declaration("app/app/finance/page.tsx", "firstAction");
    assert.match(first, /label: "Add deposit", href: add\("transactions", "deposit"\)/);
  });
});

describe("cancelling an Add dialog", () => {
  const view = (name: string) => readFileSync(new URL(`../components/app/finance/${name}.tsx`, import.meta.url), "utf8");

  it("marks every Overview first action as launched from the Overview", () => {
    const first = declaration("app/app/finance/page.tsx", "firstAction");
    assert.match(first, /extra: \{ add: what, from: "overview" \}/);
    assert.equal(first.match(/ctx\.href\(/g)?.length, 1, "every add link goes through the one helper");
  });

  it("returns to the launching Overview on cancel and stays put on save, in every Add dialog", () => {
    for (const name of ["TransactionsView", "EvaluationsView", "WithdrawalsView", "PayoutsView"]) {
      const source = view(name);
      assert.match(source, /const exit = useAddExit\(\);/, name);
      assert.match(source, /setAdding\((false|null)\);\s*exit\.cancel\(\);/, `${name}: Cancel, ×, Escape and the backdrop all return to the launch context`);
      assert.match(source, /exit\.done\(\)/, `${name}: Save stays on the page that lists the new record`);
    }
  });

  it("goes back to the Overview it came from, and never chooses the first-run itself", () => {
    const exit = declaration("components/app/finance/TransactionsView.tsx", "useAddExit");
    assert.match(exit, /params\.get\("from"\) !== "overview"\) return done\(\)/);
    // Steps back only onto that very Overview; otherwise replaces, so Cancel can never leave the app.
    assert.match(exit, /const overview = `\/app\/finance\?\$\{without\(\)\}`;/);
    assert.match(exit, /if \(previousEntryIs\(overview\)\) router\.back\(\);\s*else router\.replace\(overview\);/);
    const previous = declaration("components/app/finance/TransactionsView.tsx", "previousEntryIs");
    assert.match(previous, /url\.origin === wanted\.origin && url\.pathname === wanted\.pathname/);
    // It keeps the account and period, and only drops its own one-shot flags.
    assert.match(exit, /next\.delete\("add"\);\s*next\.delete\("from"\);/);
    assert.doesNotMatch(exit, /FinanceFirstRun|first-run"/);
  });
});


describe("the Finance loading skeleton follows the kind of account", () => {
  const shape = readFileSync(new URL("../components/app/finance/FinanceLoadingShape.tsx", import.meta.url), "utf8");
  const chrome = readFileSync(new URL("../components/app/finance/FinanceChrome.tsx", import.meta.url), "utf8");

  it("ends with two panels for an evaluation or personal Overview, four for funded or unknown", () => {
    assert.match(shape, /const lower = kind === "evaluation" \|\| kind === "cash" \? 2 : 4;/);
    assert.match(shape, /const tabs = kind === "funded" \|\| kind === "cash" \? 4 : 5;/);
    for (const kind of ["evaluation", "funded", "cash"] as const) {
      assert.equal(kind === "funded" || kind === "cash" ? 4 : 5, tabsFor(kind).length, `${kind}'s skeleton has its own number of tabs`);
    }
  });

  it("never guesses on the server, so a hard load hydrates the original skeleton", () => {
    assert.match(shape, /useSyncExternalStore\(subscribe, \(\) => kindOf\(accountId\), \(\) => null\)/);
  });

  it("is told the kinds by every Finance screen, and keeps nothing but ids and kinds", () => {
    assert.match(chrome, /<RememberAccountKinds kinds=\{Object\.fromEntries\(accounts\.map\(\(a\) => \[a\.id, a\.capitalKind\]\)\)\} current=\{account\.id\} \/>/);
    assert.match(shape, /sessionStorage/);
    assert.doesNotMatch(shape, /localStorage|\.name\b|amountMinor/);
  });
});
