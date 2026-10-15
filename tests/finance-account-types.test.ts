import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

import { financeComposition, financeHeading, financeHref, hasTab, overviewMode, tabAfterSwitch, tabFromPath, tabsFor } from "../app/app/finance/finance-tabs.ts";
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
    const source = readFileSync(new URL(`../app/app/finance/(workspace)/${path}`, import.meta.url), "utf8");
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
    const payouts = readFileSync(new URL("../app/app/finance/(workspace)/payouts/page.tsx", import.meta.url), "utf8");
    const allocation = readFileSync(new URL("../app/app/finance/(workspace)/allocation/page.tsx", import.meta.url), "utf8");
    // The guard comes before anything payout-shaped is rendered or offered. The records are read
    // first only for the header's standing (redesign, 2026-10-14).
    assert.ok(payouts.indexOf("if (!acceptsPayouts(account))") < payouts.indexOf("<MoneyFlowView"));
    assert.match(payouts, /An evaluation does not pay out\. Payouts are recorded on the funded account it leads to\./);
    assert.ok(allocation.indexOf('if (account.capitalKind === "evaluation")') < allocation.indexOf("<AllocationView"));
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
  /* The redesigned Overview (2026-10-14): one page, with a personal branch inside it. */
  const page = readFileSync(new URL("../app/app/finance/(workspace)/page.tsx", import.meta.url), "utf8");
  const personalLabels = [...page.matchAll(/personal \? "([^"]+)"/g)].map((m) => m[1]!);

  it("names its figures Taken out, Put in and spent, and Net cash flow, never coloured as a gain or a loss", () => {
    for (const label of ["Taken out", "Put in and spent", "Net cash flow"]) assert.ok(personalLabels.includes(label), label);
    assert.match(page, /tone=\{personal \? "plain" : "in"\}/);
    assert.match(page, /tone=\{personal \? "plain" : inMinor - outMinor >= 0 \? "in" : "out"\}/);
    assert.match(page, /Below: deposits and expenses\. Not trading P&L\./);
  });

  it("uses none of the words that would make a deposit income or a withdrawal profit", () => {
    for (const label of personalLabels) assert.doesNotMatch(label, /[Pp]ayout|[Pp]rofit|Money in|Money out|Net result|[Tt]rading return|ROI/);
  });

  it("draws a deposit in the neutral slate, never the loss red", () => {
    // The month chart draws a personal account's bars in neutral tones only.
    const parts = readFileSync(new URL("../components/app/finance/OverviewParts.tsx", import.meta.url), "utf8");
    assert.match(parts, /personal \? "bg-text\/60" : "bg-accent"/);
    assert.match(parts, /personal \? "bg-text\/25" : "bg-error\/80"/);
  });

  it("says withdrawal, not payout, when a personal account has something to allocate", () => {
    assert.match(page, /const noun = personal \? "withdrawal" : "payout";/);
    assert.match(page, /personal \? "No withdrawals in this period\." : "No payouts in this period\."/);
  });
});

describe("recording a deposit", () => {
  it("groups every personal category, keeping a deposit with withdrawals and apart from expenses", () => {
    // "What is it?" (redesign, 2026-10-14): deposit and withdrawal are their own kinds, apart from expenses and credits.
    const kindOf = declaration("components/app/finance/EntryForm.tsx", "kindOf");
    assert.match(kindOf, /if \(category === "deposit" \|\| category === "withdrawal"\) return category;/);
    assert.match(kindOf, /return category === "refund" \|\| category === "other_income" \? "credit" : "expense";/);
    const form = readFileSync(new URL("../components/app/finance/EntryForm.tsx", import.meta.url), "utf8");
    assert.match(form, /personal \? \["deposit", "withdrawal", "expense", "credit"\]/);
    assert.ok(categoriesFor("cash").every((c) => ["deposit", "withdrawal", "platform_data", "software_tools", "other_cost", "refund", "other_income"].includes(c)), "every personal category has a kind");
  });

  it("starts a new personal account with a deposit", () => {
    const first = declaration("app/app/finance/finance-tabs.ts", "firstAction");
    assert.match(first, /label: "Add deposit", href: add\("transactions", "deposit"\)/);
  });
});

describe("cancelling an Add dialog", () => {
  const view = (name: string) => readFileSync(new URL(`../components/app/finance/${name}.tsx`, import.meta.url), "utf8");

  it("marks every Overview first action as launched from the Overview", () => {
    const first = declaration("app/app/finance/finance-tabs.ts", "firstAction");
    assert.match(first, /href\(tab, \{ add: what, from: "overview" \}\)/);
    assert.equal(first.match(/\bhref\(/g)?.length, 1, "every add link goes through the one helper");
  });

  it("returns to the launching Overview on cancel and stays put on save, in every Add dialog", () => {
    for (const name of ["TransactionsView", "EvaluationsView", "PayoutsView"]) {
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

  it("ends with the Overview\u2019s three panels, and the account\u2019s own number of tabs", () => {
    // The redesigned Overview closes with the same three panels for every kind (2026-10-14).
    assert.match(shape, /export function FinanceLoadingLowerRow\(\) \{[\s\S]*?xl:col-span-4[\s\S]*?xl:col-span-4[\s\S]*?xl:col-span-4/);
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

/*
 * ─── One workspace with tabs ─────────────────────────────────────────────────────────
 *
 * The (workspace) layout keeps the mountain, heading, selectors and tab row mounted while
 * the trader moves between tabs; only each tab's content changes, behind a content-only
 * skeleton. Every tab still reads its own figures fresh on every visit.
 */
describe("the persistent Finance workspace", () => {
  const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const pages = ["page", "transactions/page", "payouts/page", "withdrawals/page", "evaluations/page", "allocation/page"].map((name) => ({
    name,
    source: src(`app/app/finance/(workspace)/${name}.tsx`),
  }));

  it("builds the same Finance URLs the pages always have", () => {
    assert.equal(financeHref("transactions", { account: "abc", period: "this-year" }), "/app/finance/transactions?account=abc");
    assert.equal(financeHref("overview", { account: "abc", period: "all" }), "/app/finance?account=abc&period=all");
    assert.equal(financeHref("payouts", { account: "abc", period: "last-year", extra: { add: "payout" } }), "/app/finance/payouts?account=abc&period=last-year&add=payout");
  });

  it("knows which tab a path is, and says nothing for a path that is not one", () => {
    assert.equal(tabFromPath("/app/finance"), "overview");
    assert.equal(tabFromPath("/app/finance/"), "overview");
    assert.equal(tabFromPath("/app/finance/withdrawals"), "withdrawals");
    assert.equal(tabFromPath("/app/finance/new"), null);
  });

  it("heads each tab in the account's own terms", () => {
    assert.equal(financeHeading("overview", "cash").title, "Your trading finances");
    assert.match(financeHeading("overview", "cash").description, /money you put into this account/);
    assert.equal(financeHeading("allocation", "cash").description, "Decide where each withdrawal goes, by your own plan.");
    assert.match(financeHeading("allocation", "funded").description, /each payout/);
    assert.match(financeHeading("transactions", "evaluation").description, /evaluation fee/);
  });

  it("keeps the illustrated first-run and the empty account apart", () => {
    // A trader who has never started Finance: Overview is the first-run, with no shell around it.
    assert.equal(financeComposition({ hasAccounts: true, started: false, tab: "overview" }), "hero");
    // The same trader on another tab, and every started trader everywhere, including an empty account: the shell.
    assert.equal(financeComposition({ hasAccounts: true, started: false, tab: "transactions" }), "shell");
    assert.equal(financeComposition({ hasAccounts: true, started: true, tab: "overview" }), "shell");
    // No accounts: each screen is the first-run that sends the trader to create one, with no shell around it.
    assert.equal(financeComposition({ hasAccounts: false, started: true, tab: "overview" }), "hero");
    assert.equal(financeComposition({ hasAccounts: true, started: true, tab: null }), "bare");
  });

  it("draws the shell once, in the layout, and never in a page", () => {
    const layout = src("app/app/finance/(workspace)/layout.tsx");
    const workspace = src("components/app/finance/FinanceWorkspace.tsx");
    assert.match(layout, /<FinanceWorkspace\b/);
    assert.match(layout, /getRequestFinanceStarted\(user\.uid\)/, "started on any account, read once on entry");
    assert.match(workspace, /<FinanceShell\b/);
    assert.match(workspace, /usePathname\(\)/);
    assert.match(workspace, /useSearchParams\(\)/);
    assert.match(src("components/app/finance/FinanceHeader.tsx"), /financeHref\(tabAfterSwitch\(view\.tab, a\.kind\)/, "switching keeps the tab when the next account has it");
    assert.match(workspace, /<ShellAccountsProvider accounts=\{listed\}>/, "the switcher lists the accounts the layout read");
    for (const { name, source } of pages) {
      assert.doesNotMatch(source, /FinanceShell\b|shellLinks|WorkspaceMountain|WorkspaceBackdrop/, `${name} draws no shell of its own`);
    }
  });

  it("asks for a fresh layout when the page and the shell disagree about the first-run", () => {
    const overview = pages[0].source;
    assert.match(overview, /if \(mode === "first-run"\) return <FinanceShellExpected shown=\{false\} \/>;/);
    assert.equal(overview.match(/<FinanceShellExpected shown \/>/g)?.length, 3, "the empty account and the workspace (evaluation, and funded or personal) all expect the shell");
    assert.match(src("components/app/finance/FinanceWorkspace.tsx"), /if \(actual === shown \|\| asked\.current\) return;\s*asked\.current = true;\s*router\.refresh\(\);/);
  });

  it("shows a content-only skeleton on a tab change, and the whole workspace only on entry", () => {
    assert.match(src("app/app/finance/(workspace)/loading.tsx"), /return <FinanceContentLoading \/>;/);
    const workspace = src("components/app/finance/FinanceWorkspace.tsx");
    const tab = workspace.slice(workspace.indexOf("export function FinanceContentLoading"));
    const entry = src("app/app/finance/loading.tsx");
    assert.match(tab, /data-route-loading="Finance content"/);
    assert.doesNotMatch(tab, /WorkspaceLoadingBackdrop|WorkspaceMountain|FinanceLoadingFrame|<h1/, "nothing the shell already shows");
    assert.match(tab, /<FinanceLoadingLowerRow \/>/);
    assert.doesNotMatch(entry, /WorkspaceLoadingBackdrop/, "no mountain since the redesign");
    assert.match(entry, /<FinanceLoadingFrame>/);
  });

  it("reads the selected account alone, and the whole list only when a screen needs it", () => {
    const context = src("app/app/finance/finance-context.ts");
    assert.match(context, /isRecordId\(requested\) \? getAccount\(user\.uid, requested\)/);
    assert.match(context, /getRequestAccounts\(user\.uid\), getRequestScopePreference\(user\.uid\)/, "the list only when the URL names no account, once per request");
    assert.match(context, /isRecordId\(requested\) \? readAccountFinance\(user\.uid, requested\) : null/, "the ledger is read alongside the account");
    const overview = pages[0].source;
    assert.match(overview, /accountHasRecords \|\| \(await financeStartedElsewhere\(ctx\.uid, account\.id\)\)/, "only an empty account asks about the others");
    assert.match(overview, /listAccountsLinkedTo\(ctx\.uid, account\.id\)/);
    assert.match(src("app/app/finance/finance-standing.ts"), /getAccount\(ctx\.uid, account\.sourceAccountId\)/, "the break-even source, read once for the header and Overview");
    assert.doesNotMatch(src("app/app/finance/finance-standing.ts"), /getRequestAccounts|listAccounts\(/, "the header never reads every account");
    const evaluations = pages.find((p) => p.name === "evaluations/page")!.source;
    assert.match(evaluations, /listAccountsLinkedTo\(ctx\.uid, account\.id\)/);
    for (const { name, source } of pages.slice(1)) assert.doesNotMatch(source, /allAccounts|listAccounts\(/, `${name} never reads every account`);
  });

  it("still verifies the session, with revocation, on every request", () => {
    const session = src("lib/auth/session.ts");
    assert.match(session, /verifySessionCookie\(cookie, true\)/);
    assert.match(session, /export const getRequestSessionUser = cache\(getSessionUser\);/, "deduplicated within one render, never across requests");
    assert.match(src("app/app/finance/(workspace)/layout.tsx"), /getRequestSessionUser\(\)/);
    assert.match(src("app/app/finance/finance-context.ts"), /getRequestSessionUser\(\)/);
  });
});

