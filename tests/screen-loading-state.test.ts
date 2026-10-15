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
    /* Populated Insights (redesign "the ledger", 2026-10-14) has no mountain, and neither has its loading shape. */
    assert.match(src("app/app/insights/loading.tsx"), /workspace=\{<InsightsSkeleton \/>\}/);
    assert.match(src("components/app/insights/InsightsSkeleton.tsx"), /<AccountSelectPlaceholder \/>/);
    assert.match(src("app/app/insights/page.tsx"), /<>\s*<AppPage className="py-6">\s*\{report \? \(\s*<InsightsLedger/);
    assert.doesNotMatch(src("app/app/insights/page.tsx"), /WorkspaceBackdrop/);
    assert.match(entry, /<InsightsFirstRun theme=\{theme\} accounts=\{\[\]\} account=\{undefined\} accountHref=\{noHref\} \/>/);
    assert.match(firstRun, /\{chooser \?\? \(account \? \(\s*<CalendarAccountSelect accounts=\{accounts\} account=\{account\} href=\{accountHref\} \/>\s*\) : null\)\}/, "the first-run's own chooser is unchanged");
    const page = src("app/app/insights/page.tsx");
    assert.doesNotMatch(page, /AccountSelectPlaceholder/, "the page never passes a stand-in");
    assert.match(page, /const chooser = <InsightsScopeSelect options=\{options\} current=\{scopeParam\(scope\)\} \/>;/);
    assert.match(page, /<InsightsLedger[\s\S]*?chooser=\{chooser\}/);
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

  it("Development's loading frames are the screens themselves: the first run, or the workspace's shape in the page's own frame", () => {
    const page = src("app/app/development/page.tsx");
    const entry = src("components/app/DevelopmentEntryLoading.tsx");
    /* 4l (King, 2026-10-14): the loading frame draws the same first run, with no destination and no suggestion. */
    assert.match(entry, /<DevelopmentScreen start=\{\{ hasAccount: known\.accounts === false \? false : null, suggestion: null \}\} \/>/);
    assert.match(page, /<DevelopmentScreen start=\{\{ hasAccount: accounts\.length > 0, suggestion:/);
    /* Option C (King, 2026-10-14): no backdrop on the page or its loading frame; both in AppPage. */
    assert.match(src("app/app/development/loading.tsx"), /workspace=\{<DevelopmentSkeleton \/>\}/);
    assert.doesNotMatch(src("app/app/development/loading.tsx"), /WorkspaceLoadingBackdrop/);
    assert.doesNotMatch(page, /WorkspaceBackdrop/);
    assert.match(page, /<AppPage className="py-6">\s*\{already \?/);
    assert.match(src("components/app/development/DevelopmentSkeleton.tsx"), /<AppPage className="py-6">/);
    for (const path of ["app/app/development/new/loading.tsx", "app/app/development/review/loading.tsx", "app/app/development/history/loading.tsx"]) {
      assert.match(src(path), /<AppPage className="py-6">/, path);
      assert.doesNotMatch(src(path), /WorkspaceLoadingBackdrop|cookies\(|firestore/, `${path}: no backdrop, reads nothing`);
    }
    assert.match(src("components/app/DevelopmentScreen.tsx"), /<DevelopmentFirstRun start=\{start\} \/>/);
    assert.match(src("components/app/DevelopmentFirstRun.tsx"), /hasAccount: boolean \| null;/);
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
      /* Insights' first run has artwork per theme; Development's (4l) is drawn in tokens and needs none. */
      if (path.includes("Insights")) assert.match(entry, /if \(frame === "neutral" \|\| !theme\)/, `${path}: no theme cookie, no guessed artwork`);
      else assert.doesNotMatch(entry.replace(/\/\*[\s\S]*?\*\//g, ""), /theme/iu, `${path}: no theme needed, so none read`);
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
    const order = (source: string) => ["<SettingsHeader />", "<SettingsAccount>", "<SettingsAppearance", "<SettingsCoach", "<SettingsHelp />"].map((tag) => source.indexOf(tag));
    for (const source of [loading, page]) {
      const at = order(source);
      assert.ok(at.every((i) => i >= 0) && at.every((i, n) => n === 0 || i > at[n - 1]!), "header, account, appearance, coach, help");
    }
    assert.match(loading, /<div data-route-loading="Settings" className=\{SETTINGS_COLUMN\}>/);
    assert.match(page, /<div className=\{SETTINGS_COLUMN\}>/);
  });

  it("holds only who is signed in and their coach, each in its own shape, and never touches the sign-out itself", () => {
    assert.match(loading, /<SettingsAccount>\s*<IdentityPlaceholder \/>\s*<\/SettingsAccount>/);
    assert.match(page, /<SettingsAccount>\s*<SidebarUser name=\{name\} email=\{user\.email\} saveName=\{saveDisplayNameAction\} \/>\s*<\/SettingsAccount>/);
    assert.match(loading, /<SettingsCoach coach=\{undefined\} style=\{null\} \/>/);
    assert.doesNotMatch(loading, /SidebarUser|signOut/);
    const screen = src("app/app/settings/settings-screen.tsx");
    const identity = src("components/layout/SidebarUser.tsx");
    assert.match(screen, /bg-surface-raised size-14 shrink-0 rounded-full/, "the initials disc");
    assert.match(identity, /size-14 shrink-0 place-items-center rounded-full/, "the same disc in the real row");
    assert.match(screen, /h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-small font-medium/, "the sign-out button's box");
    assert.match(identity, /h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-5 text-small font-medium/, "the same box in the real row");
  });

  it("sets the theme control from the cookie the page starts from, and reads nothing else", () => {
    assert.match(loading, /const theme = readTheme\(\(await cookies\(\)\)\.get\(THEME_COOKIE\)\?\.value\);/);
    assert.match(loading, /<SettingsAppearance theme=\{theme\} \/>/);
    assert.doesNotMatch(loading, /getSessionUser|firestore|presence/);
  });
});
