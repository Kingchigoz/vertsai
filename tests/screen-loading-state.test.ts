import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { developmentEntryFrame } from "../app/app/development/development-loading.ts";
import { insightsEntryFrame } from "../app/app/insights/insights-loading.ts";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { presenceTag } from "../lib/presence-identity.ts";

/*
 * Insights, Development and Settings are each one screen for every trader. Their loading
 * frames used to be hand-drawn stand-ins — an abstract wall, an abstract room, a list of rows
 * missing its first section — that the real screen then replaced and moved (the Insights
 * heading by 40×79px at 1440 and 209px at 834; Development's hero by 29px; Settings' sections
 * reshuffling under its heading). Now each loading frame is the screen itself, with only what
 * depends on the trader held: the account chooser's box on Insights and Development, the
 * signed-in identity's row on Settings. Measured equal in Chrome at 390, 834 and 1440.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("Insights and Development: the screen that is coming, from the signed-in trader's own hint", () => {
  for (const [name, decide] of [["Insights", insightsEntryFrame]] as const) {
    it(`${name}: chooser held, no chooser, or neutral`, () => {
      assert.equal(decide(true), "with-account");
      assert.equal(decide(false), "no-account");
      assert.equal(decide(null), "neutral");
    });

    it(`${name}: uses only the signed-in trader's own hint`, () => {
      const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: true, finance: null, setups: null, financeWrites: 0 });
      const frame = (sessionTag: string | null) => decide(presenceFor(parsePresence(hintOfA), sessionTag).accounts);
      assert.equal(frame(presenceTag("trader-a")), "with-account");
      assert.equal(frame(presenceTag("trader-b")), "neutral");
      assert.equal(frame(null), "neutral");
    });
  }

  it("Insights loads in the shape it lands in: the populated screen with an account, the first-run without", () => {
    const entry = src("components/app/InsightsEntryLoading.tsx");
    const firstRun = src("components/app/InsightsFirstRun.tsx");
    assert.match(entry, /frame === "with-account" \? \(\s*workspace/);
    /* Populated Insights lives in the shared workspace shell, mountain included, and so does its loading shape. */
    assert.match(src("app/app/insights/loading.tsx"), /<WorkspaceLoadingBackdrop>\s*<InsightsSkeleton \/>\s*<\/WorkspaceLoadingBackdrop>/);
    assert.match(src("components/app/insights/InsightsSkeleton.tsx"), /<AccountSelectPlaceholder \/>/);
    assert.match(src("app/app/insights/page.tsx"), /<WorkspaceBackdrop theme=\{theme\}>\s*<AppPage className="py-6">/);
    assert.match(entry, /<InsightsFirstRun theme=\{theme\} accounts=\{\[\]\} account=\{undefined\} accountHref=\{noHref\} \/>/);
    assert.match(firstRun, /\{chooser \?\? \(account \? \(\s*<CalendarAccountSelect accounts=\{accounts\} account=\{account\} href=\{accountHref\} \/>\s*\) : null\)\}/, "the first-run's own chooser is unchanged");
    const page = src("app/app/insights/page.tsx");
    assert.doesNotMatch(page, /AccountSelectPlaceholder/, "the page never passes a stand-in");
    assert.match(page, /const chooser = <InsightsScopeSelect options=\{options\} current=\{scopeParam\(scope\)\} \/>;/);
    assert.match(page, /<InsightsScreen[\s\S]*?chooser=\{chooser\}/);
  });

  it("Development: the workspace for a trader with a focus, the first run without one, neutral when unknown", () => {
    assert.equal(developmentEntryFrame(true, true), "workspace");
    assert.equal(developmentEntryFrame(false, true), "first-run");
    assert.equal(developmentEntryFrame(undefined, false), "first-run", "no account, no focus");
    assert.equal(developmentEntryFrame(undefined, true), "neutral");
    assert.equal(developmentEntryFrame(null, null), "neutral");
    const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: true, finance: null, setups: null, development: true, financeWrites: 0 });
    const frame = (sessionTag: string | null) => {
      const known = presenceFor(parsePresence(hintOfA), sessionTag);
      return developmentEntryFrame(known.development, known.accounts);
    };
    assert.equal(frame(presenceTag("trader-a")), "workspace");
    assert.equal(frame(presenceTag("trader-b")), "neutral", "another trader's hint is ignored");
  });

  it("Development's loading frames are the screens themselves: the first run, or the workspace's shape in the mountain shell", () => {
    const page = src("app/app/development/page.tsx");
    const entry = src("components/app/DevelopmentEntryLoading.tsx");
    assert.match(entry, /<DevelopmentScreen theme=\{theme\} action=\{null\} \/>/);
    assert.match(page, /<DevelopmentScreen theme=\{theme\} action=\{/);
    assert.match(src("app/app/development/loading.tsx"), /<WorkspaceLoadingBackdrop>\s*<DevelopmentSkeleton \/>\s*<\/WorkspaceLoadingBackdrop>/);
    assert.match(page, /<WorkspaceBackdrop theme=\{theme\}>\s*<AppPage className="py-6">/);
    assert.match(src("components/app/DevelopmentScreen.tsx"), /<DevelopmentFirstRun theme=\{theme\} action=\{action\}>/);
  });

  it("neither invents data, draws a mountain, or reads anything but cookies while loading", () => {
    for (const path of ["app/app/insights/loading.tsx", "app/app/development/loading.tsx"]) {
      const loading = src(path);
      assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/, path);
      assert.doesNotMatch(loading, /getSessionUser|verifySessionCookie|firestore|presence-server/, path);
    }
    for (const path of ["components/app/InsightsEntryLoading.tsx", "components/app/DevelopmentEntryLoading.tsx"]) {
      const entry = src(path);
      assert.doesNotMatch(entry, /WorkspaceMountain|WorkspaceBackdrop|WorkspaceLoadingBackdrop/, path);
      assert.match(entry, /if \(frame === "neutral" \|\| !theme\)/, `${path}: no theme cookie, no guessed artwork`);
    }
  });

  it("each page tells the next loading screen what is true, from the read it already makes", () => {
    for (const path of ["app/app/insights/page.tsx", "app/app/development/page.tsx"]) {
      const page = src(path);
      assert.match(page, /\{user \? <PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts=\{accounts\.length > 0\}( development(=\{false\})?)? \/> : null\}/, path);
      assert.equal(page.match(/listAccounts\(/g)?.length, 1, `${path}: no new read`);
    }
    /* Development also says whether there is a current focus, from the read it already makes. */
    assert.match(src("app/app/development/page.tsx"), /accounts=\{accounts\.length > 0\} development \/>/);
    assert.match(src("app/app/development/page.tsx"), /accounts=\{accounts\.length > 0\} development=\{false\} \/>/);
  });

  it("the chooser's box reserves a typical name's width where the header sizes the chooser to its name", () => {
    assert.match(src("components/app/CalendarAccountSelect.tsx"), /<span className="inline-block w-28" \/>/);
  });
});

describe("Settings: the page itself, with only the signed-in identity held", () => {
  const loading = src("app/app/settings/loading.tsx");
  const page = src("app/app/settings/page.tsx");

  it("draws the page's own sections, in the page's own order", () => {
    const order = (source: string) => ["<SettingsHeader />", "<SettingsAccount>", "<SettingsAppearance", "<SettingsUpcoming />"].map((tag) => source.indexOf(tag));
    for (const source of [loading, page]) {
      const at = order(source);
      assert.ok(at.every((i) => i >= 0) && at.every((i, n) => n === 0 || i > at[n - 1]!), "header, account, appearance, upcoming");
    }
    assert.match(loading, /<div data-route-loading="Settings" className=\{SETTINGS_COLUMN\}>/);
    assert.match(page, /<div className=\{SETTINGS_COLUMN\}>/);
  });

  it("holds only who is signed in, in the identity row's own shape, and never touches the sign-out itself", () => {
    assert.match(loading, /<SettingsAccount>\s*<IdentityPlaceholder \/>\s*<\/SettingsAccount>/);
    assert.match(page, /<SettingsAccount>\s*<SidebarUser name=\{user\.name\} email=\{user\.email\} \/>\s*<\/SettingsAccount>/);
    assert.doesNotMatch(loading, /SidebarUser|signOut/);
    const screen = src("app/app/settings/settings-screen.tsx");
    assert.match(screen, /size-10 shrink-0 rounded-full border/, "the initials disc");
    assert.match(screen, /h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-small/, "the sign-out button's box");
  });

  it("sets the theme control from the cookie the page starts from, and reads nothing else", () => {
    assert.match(loading, /const theme = readTheme\(\(await cookies\(\)\)\.get\(THEME_COOKIE\)\?\.value\);/);
    assert.match(loading, /<SettingsAppearance theme=\{theme\} \/>/);
    assert.doesNotMatch(loading, /getSessionUser|firestore|presence/);
  });
});
