import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { APP_NAV, navInGroup } from "../lib/navigation.ts";

/*
 * Finance's first run, and the rail and Settings changes that came with it. The components
 * are .tsx and the suite runs plain TypeScript, so the wiring is read from source; the
 * layout itself was checked in the browser at every width it is asked to fit.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sidebar = read("components/layout/Sidebar.tsx");
const mobileNav = read("components/layout/MobileNav.tsx");
const settings = read("app/app/settings/page.tsx");
const page = read("app/app/finance/(workspace)/page.tsx");
const hero = read("components/app/FinanceFirstRun.tsx");
const placeholder = read("app/app/finance/new/page.tsx");

describe("Finance in the rail", () => {
  it("sits directly under Calendar, at /app/finance", () => {
    const labels = APP_NAV.map((item) => item.label);
    assert.equal(labels.indexOf("Finance"), labels.indexOf("Calendar") + 1);
    const finance = APP_NAV.find((item) => item.label === "Finance")!;
    assert.equal(finance.href, "/app/finance");
    assert.equal(finance.group, "product");
  });

  it("leaves Settings as the rail's last item, on its own", () => {
    assert.equal(APP_NAV.at(-1)!.label, "Settings");
    assert.deepEqual(navInGroup("account").map((item) => item.label), ["Settings"]);
  });
});

describe("who is signed in, and signing out", () => {
  it("is no longer in the desktop rail or the mobile drawer", () => {
    for (const source of [sidebar, mobileNav]) {
      assert.doesNotMatch(source, /SidebarUser|signOut|userEmail/);
    }
  });

  it("lives in Settings, through the one existing sign-out", () => {
    assert.match(settings, /import \{ SidebarUser \} from "@\/components\/layout\/SidebarUser"/);
    assert.match(settings, /<SidebarUser name=\{name\} email=\{user\.email\} saveName=\{saveDisplayNameAction\} \/>/);
    // Account above Appearance: in the sections themselves, and in the order the page draws them.
    const screen = read("app/app/settings/settings-screen.tsx");
    assert.ok(screen.indexOf('id="account"') < screen.indexOf('id="appearance"'));
    assert.ok(settings.indexOf("<SettingsAccount>") < settings.indexOf("<SettingsAppearance"));
    assert.match(read("components/layout/SidebarUser.tsx"), /signOutEverywhereOnThisDevice\(\)/);
  });
});

describe("Finance's first run", () => {
  it("owns a loading boundary that names it and holds no user data", () => {
    const loading = read("app/app/finance/loading.tsx");
    assert.match(loading, /data-route-loading="Finance"\s+role="status"\s+aria-live="polite"/);
    assert.match(loading, /Loading Finance…/);
    assert.match(loading, /motion-safe:animate-pulse/);
    // It reads the theme cookie, to draw the right mountain, and nothing else: no session, no database.
    assert.doesNotMatch(loading, /getSessionUser|firestore/);
  });

  it("holds the populated workspace's footprint while it loads, with no user data", () => {
    const loading = read("app/app/finance/loading.tsx");
    // The tab row and the last panel row take the account's shape when known; five tabs and four panels otherwise.
    assert.match(loading, /<FinanceLoadingFrame>/);
    assert.match(read("components/app/finance/FinanceLoadingShape.tsx"), /const tabs = kind === "funded" \|\| kind === "cash" \? 4 : 5;/, "the account's own tabs");
    assert.match(loading, /xl:col-span-8/, "the Overview's wide first panel (redesign, 2026-10-14)");
    assert.doesNotMatch(loading, /\$\d|money\(|getSessionUser/);
  });

  it("is behind the session, and the first run is the workspace's own", () => {
    const context = read("app/app/finance/finance-context.ts");
    assert.match(context, /redirect\(`\/login\?next=\$\{encodeURIComponent\(loginPath\)\}`\)/);
    assert.match(page, /resolveFinanceContext\(searchParams, "\/app\/finance"\)/);
    // The first run only for a trader with no Finance record on any account, led by that account's own first actions.
    // The persistent workspace draws it (so moving between accounts never takes it down); the page confirms the composition.
    assert.match(page, /if \(mode === "first-run"\) return <FinanceShellExpected shown=\{false\} \/>;/);
    const workspace = read("components/app/finance/FinanceWorkspace.tsx");
    assert.match(workspace, /account=\{\{ name: account\.name, kind: account\.capitalKind \}\}/);
    assert.match(workspace, /first=\{\{ primary: \{ label: first\.label, href: first\.href \}, secondary: first\.secondary \}\}/);
  });

  /* Redesign 4j (King approved 2026-10-13): "What goes in. What comes out.", for every trader. */
  it("speaks to every trader, not only prop firm traders", () => {
    assert.match(hero, /What goes in\./);
    assert.match(hero, /What comes out\./);
    assert.match(hero, /deposits and withdrawals, broker fees, data and platform costs, and evaluations and payouts if you trade with a prop firm/);
    assert.match(hero, /Vertsai only records what you enter\. It never holds or moves money\./);
  });

  it("shows each kind of account its own example, labelled as one", () => {
    assert.match(hero, /const KIND: Record<CapitalKind, AccountKind> = \{ cash: "personal", evaluation: "evaluation", funded: "funded" \}/);
    for (const title of ["Example personal account", "Example evaluation", "Example funded account"]) assert.match(hero, new RegExp(title));
    assert.match(hero, /<figure/);
    assert.match(hero, /<figcaption/);
    assert.match(hero, /aria-hidden="true" className=\{cn\(glass\.tile/, "the replica is a picture, not data");
  });

  it("plays once and holds still, with a reduced-motion state", () => {
    assert.doesNotMatch(hero, /infinite/);
    assert.match(hero, /prefers-reduced-motion: reduce/);
    assert.doesNotMatch(hero, /backdrop-blur/);
  });

  it("reads nothing: every action and name comes from the workspace", () => {
    assert.doesNotMatch(hero, /firestore|getSessionUser/i);
    assert.doesNotMatch(placeholder, /<form|action=|firestore/i);
  });
});

describe("the Finance workspace", () => {
  const context = read("app/app/finance/finance-context.ts");
  const chrome = read("components/app/finance/FinanceChrome.tsx");
  const workspace = read("components/app/finance/FinanceWorkspace.tsx");
  const pages = ["page", "transactions/page", "payouts/page", "evaluations/page", "allocation/page"].map((name) => read(`app/app/finance/(workspace)/${name}.tsx`));

  it("defines the Finance tabs once, in order, and builds every screen's links from them", () => {
    // Which of them each kind of account shows is tested in finance-account-types.test.ts.
    const labels = [...read("app/app/finance/finance-tabs.ts").matchAll(/label: "([A-Za-z]+)", path: "\/app\/finance/g)].map((m) => m[1]);
    assert.deepEqual(labels, ["Overview", "Transactions", "Payouts", "Withdrawals", "Evaluations", "Allocation"]);
    // The header's tab row is built in one place (finance-standing), from FINANCE_TABS; no screen builds its own.
    assert.match(read("app/app/finance/finance-standing.ts"), /tabsFor\(account\.capitalKind\)\.map\(\(id\) => \(\{ id, label: FINANCE_TABS\.find/);
    for (const source of pages) assert.doesNotMatch(source, /FinanceShell\b|shellLinks/);
  });

  it("is always exactly one account: no all-accounts state anywhere in Finance", () => {
    for (const source of [context, chrome, workspace, ...pages]) assert.doesNotMatch(source, /all accounts|kind: "all"|DEFAULT_SCOPE/i);
    assert.match(read("app/app/finance/finance-tabs.ts"), /query\.set\("account", next\.account\);/, "every Finance link carries the account");
    assert.match(context, /account: next\.account \?\? selected\.id/);
    // The switcher links to one account each, keeping the tab when the next account has it.
    assert.match(read("components/app/finance/FinanceHeader.tsx"), /financeHref\(tabAfterSwitch\(view\.tab, a\.kind\), \{ account: a\.id, period: view\.period\.key \}\)/);
  });

  it("reads each screen's records beneath the selected account only", () => {
    for (const source of pages) assert.match(source, /resolveFinanceContext\(searchParams, "\/app\/finance/);
    assert.match(context, /ctx\.pendingFinance \?\? readAccountFinance\(ctx\.uid, ctx\.account\.id\)/);
  });

  it("has no mountain in the redesign (King approved, 2026-10-14): neither the shell nor any screen draws one", () => {
    assert.doesNotMatch(chrome, /WorkspaceMountain/);
    for (const source of pages) assert.doesNotMatch(source, /WorkspaceMountain|WorkspaceBackdrop/);
  });
});
