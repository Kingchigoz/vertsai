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
    assert.match(settings, /<SidebarUser name=\{user\.name\} email=\{user\.email\} \/>/);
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
    assert.match(loading, /xl:grid-cols-4/, "four compact figures");
    assert.doesNotMatch(loading, /\$\d|money\(|getSessionUser/);
  });

  it("is behind the session and resolves the theme like every other page", () => {
    const context = read("app/app/finance/finance-context.ts");
    assert.match(context, /redirect\(`\/login\?next=\$\{encodeURIComponent\(loginPath\)\}`\)/);
    assert.match(context, /resolveTheme\(/);
    assert.match(page, /resolveFinanceContext\(searchParams, "\/app\/finance"\)/);
    // The illustrated first-run only for a trader with no Finance record on any account, led by that account's own first action.
    // The persistent workspace draws it (so moving between accounts never takes it down); the page confirms the composition.
    assert.match(page, /if \(mode === "first-run"\) return <FinanceShellExpected shown=\{false\} \/>;/);
    assert.match(read("components/app/finance/FinanceWorkspace.tsx"), /<FinanceFirstRun theme=\{theme\} createHref=\{first\.href\} accountSelect=\{accountSelect\} \/>/);
  });

  it("shows the night desk in dark and the daylight desk in light", () => {
    assert.match(hero, /dark: \{ asset: financeDesk, path: "\/brand\/finance-desk\.png" \}/);
    assert.match(hero, /light: \{ asset: financeDeskLight, path: "\/brand\/finance-desk-light\.png" \}/);
  });

  it("never enlarges the 1672-pixel plates past 1.1 times, nor crops or stretches them", () => {
    assert.match(hero, /min\(1840px,/);
    assert.equal(hero.match(/aspect-\[1672\/941\]/g)?.length, 1);
  });

  it("fades from the copy into the desk before the books, never across them", () => {
    // The books stand at 37.5rem; the wash is solid to 29rem and gone 8rem later, just short of them.
    assert.match(hero, /calc\(\(100cqw - 37\.5rem\) \* 1\.346\)/);
    assert.match(hero, /\[--finance-copy-end:29rem\]/);
    assert.match(hero, /transparent calc\(var\(--finance-copy-end\) \+ 8rem\)/);
    assert.doesNotMatch(hero, /bg-linear-to-r/, "no share-of-the-frame wash left over the desk");
  });

  it("draws the sharp desk once; every other copy of the plate is a small, blurred one", () => {
    assert.equal(hero.match(/priority/g)?.length, 1, "only the sharp desk is fetched eagerly");
    assert.equal(hero.match(/<Image/g)?.length, 4, "the desk, night's room, daylight's focus layer and its mirror");
    assert.equal(hero.match(/sizes="480px"/g)?.length, 3);
    assert.ok(hero.indexOf("<ButtonLink") < hero.indexOf("<Image"), "the desk follows the copy in reading order");
  });

  it("in daylight carries the desk on under the benefits, mirrored, instead of ending on a flat wall", () => {
    const day = hero.slice(hero.indexOf("{light ? (\n"), hero.indexOf(") : (", hero.indexOf("{light ? (\n")));
    assert.match(day, /-scale-y-100/);
    assert.match(hero, /linear-gradient\(to_bottom,#000_78%,/);
    assert.doesNotMatch(day, /0\.94-4rem/, "the benefits' veil is not anchored to the desk");
    assert.match(hero, /color-mix\(in oklab, var\(--finance-wall\) 80%, transparent\) 13\.5rem/);
  });

  it("stands on a wall in daylight, not the page's near-white", () => {
    assert.match(hero, /\[\[data-theme=light\]_&\]:\[--finance-wall:#dce0e4\]/);
    assert.doesNotMatch(hero, /from-bg|via-bg|var\(--color-bg\) var\(--finance-copy-end\)/, "every wash is in the wall's colour");
  });

  it("keeps the daylight accent above 3:1 on the wall", () => {
    assert.match(hero, /color-mix\(in_oklab,var\(--color-accent-deep\)_80%,var\(--color-text\)\)/);
  });

  it("gives the four benefits their own heading level under the page's one h1", () => {
    assert.match(hero, /<h2 className="sr-only">What Finance will do<\/h2>/);
    assert.equal(hero.match(/<h3 /g)?.length, 1);
    assert.doesNotMatch(hero.slice(hero.indexOf("BENEFITS.map")), /<h2 /);
  });

  it("says what it says, with the one action and the four benefits", () => {
    assert.match(hero, /Track your\s*<br \/>\s*trading finances\s*<br \/>/);
    assert.match(hero, />\s*with clarity\.\s*</);
    assert.match(hero, /Add your first transaction/);
    for (const title of ["Track Everything", "See Your Progress", "Plan Your Payouts", "All in One Place"]) {
      assert.match(hero, new RegExp(`title: "${title}"`));
    }
  });

  it("shows no figures, because nothing is recorded yet", () => {
    assert.doesNotMatch(hero, /\$\d|firestore/i);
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
    // The persistent workspace builds the tab row; no screen draws one of its own.
    assert.match(workspace, /tabsFor\(account\.capitalKind\)\.map\(\(id\) => \(\{ id, label: FINANCE_TABS\.find/);
    for (const source of pages) assert.doesNotMatch(source, /FinanceShell\b|shellLinks/);
  });

  it("is always exactly one account: no all-accounts state anywhere in Finance", () => {
    for (const source of [context, chrome, workspace, ...pages]) assert.doesNotMatch(source, /all accounts|kind: "all"|DEFAULT_SCOPE/i);
    assert.match(read("app/app/finance/finance-tabs.ts"), /query\.set\("account", next\.account\);/, "every Finance link carries the account");
    assert.match(context, /account: next\.account \?\? selected\.id/);
    assert.match(workspace, /account: next\.account \?\? account\.id/);
  });

  it("reads each screen's records beneath the selected account only", () => {
    for (const source of pages) assert.match(source, /resolveFinanceContext\(searchParams, "\/app\/finance/);
    assert.match(context, /ctx\.pendingFinance \?\? readAccountFinance\(ctx\.uid, ctx\.account\.id\)/);
  });

  it("keeps the mountain at the top of every populated screen, faded rather than boxed", () => {
    // The mountain is the shared workspace mountain now; Finance draws it, it does not redraw it.
    const mountain = read("components/app/WorkspaceMountain.tsx");
    assert.match(chrome, /<WorkspaceMountain theme=\{theme\} \/>/);
    assert.match(mountain, /mountain\.png/);
    assert.match(mountain, /mountain-light\.png/);
    assert.match(mountain, /maskComposite: "intersect"/);
  });
});
