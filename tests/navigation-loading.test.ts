import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);

function source(path: string) {
  return readFileSync(new URL(path, root), "utf8");
}

const boundaries = [
  ["app/app/ai-coach/choose/loading.tsx", "CoachLoading"],
] as const;

/*
 * Home chooses its frame from the trader's own presentation hint, as Calendar does: the first run
 * with no account, the dashboard's frame (HomeLoading) with accounts, nothing when not known.
 */
test("Home owns a loading boundary drawn from its own destination", () => {
  const file = source("app/app/(home)/loading.tsx");
  assert.match(file, /export default async function Loading\(\)/);
  assert.match(file, /<HomeEntryLoading presence=/);
  const entry = source("components/app/home/HomeEntryLoading.tsx");
  assert.match(entry, /if \(known\.accounts === true\) return <HomeLoading \/>;/);
  assert.match(entry, /<HomeFirstRun firstName=\{null\} stage="no-accounts" tag=\{sessionTag\} \/>/);
  assert.doesNotMatch(file, /prefetch|router\.prefetch|getSessionUser|firestore/);
});

test("every primary app destination owns a loading boundary", () => {
  for (const [path, component] of boundaries) {
    const file = source(path);
    assert.match(file, new RegExp(`import \\{ ${component} \\}`), path);
    // The skeleton is the default export itself, or the one thing a default-exported loading
    // function renders inside the workspace mountain's loading backdrop.
    const direct = new RegExp(`export default ${component}`).test(file);
    const wrapped =
      /export default function/.test(file) &&
      new RegExp(`<WorkspaceLoadingBackdrop>\\s*<${component} />\\s*</WorkspaceLoadingBackdrop>`).test(file);
    assert.ok(direct || wrapped, `${path} renders ${component}`);
    assert.doesNotMatch(file, /prefetch|router\.prefetch/, path);
  }
});

/*
 * Accounts chooses its frame from the trader's own presentation hint (see
 * tests/accounts-loading-state.test.ts): the first-run, the workspace's own skeleton, or
 * nothing. Its account and edit pages keep the original AccountsLoading composition.
 */
test("Accounts owns a loading boundary drawn from its own destination", () => {
  const file = source("app/app/accounts/loading.tsx");
  assert.match(file, /export default async function Loading\(\)/);
  assert.match(file, /<AccountsEntryLoading\b/);
  assert.match(file, /workspace=\{\s*<WorkspaceLoadingBackdrop>\s*<AppPage>\s*<AccountsWorkspaceSkeleton \/>/);
  assert.match(file, /other=\{\s*<WorkspaceLoadingBackdrop>\s*<AccountsLoading \/>\s*<\/WorkspaceLoadingBackdrop>/);
  assert.doesNotMatch(file, /prefetch|router\.prefetch/);
});

/*
 * Calendar likewise draws its own destination: its "add an account" screen, its own heading,
 * tabs and grid with placeholders, or nothing (see tests/calendar-loading-state.test.ts).
 */
test("Calendar owns a loading boundary drawn from its own destination", () => {
  const file = source("app/app/calendar/loading.tsx");
  assert.match(file, /export default async function Loading\(\)/);
  assert.match(file, /<CalendarEntryLoading\b/);
  assert.match(file, /workspace=\{<CalendarWorkspaceSkeleton serverToday=\{utcDay\(new Date\(\)\)\} \/>\}/);
  assert.doesNotMatch(file, /prefetch|router\.prefetch/);
});

/*
 * Trades draws its own header in every frame, and its "no accounts yet" block when that is
 * known (see tests/trades-loading-state.test.ts). A trade, its edit form and the importer keep
 * the original TradesLoading composition.
 */
test("Trades owns a loading boundary drawn from its own destination", () => {
  const file = source("app/app/trades/loading.tsx");
  assert.match(file, /export default async function Loading\(\)/);
  assert.match(file, /<TradesEntryLoading\b/);
  assert.match(file, /other=\{<TradesLoading \/>\}/);
  assert.doesNotMatch(file, /prefetch|router\.prefetch/);
});

/*
 * The Playbook draws its own first-run or header, from whether the trader has any setup
 * (see tests/playbook-loading-state.test.ts). A setup, a new setup and an edit form keep the
 * PlaybookLoading composition.
 */
test("Playbook owns a loading boundary drawn from its own destination", () => {
  const file = source("app/app/playbook/loading.tsx");
  assert.match(file, /export default async function Loading\(\)/);
  assert.match(file, /<PlaybookEntryLoading\b/);
  assert.match(file, /other=\{<PlaybookLoading \/>\}/);
  assert.doesNotMatch(file, /prefetch|router\.prefetch/);
});

/*
 * Insights, Development and Settings draw their own screens while they load (see
 * tests/screen-loading-state.test.ts): the hand-drawn rooms and rows that stood in for them
 * are gone.
 */
test("Insights, Development and Settings own loading boundaries drawn from their own screens", () => {
  assert.match(source("app/app/insights/loading.tsx"), /<InsightsEntryLoading\b/);
  assert.match(source("app/app/development/loading.tsx"), /<DevelopmentEntryLoading\b/);
  const settings = source("app/app/settings/loading.tsx");
  assert.match(settings, /<SettingsHeader \/>/);
  assert.match(settings, /<SettingsAccount>\s*<IdentityPlaceholder \/>\s*<\/SettingsAccount>/);
  for (const path of ["app/app/insights/loading.tsx", "app/app/development/loading.tsx", "app/app/settings/loading.tsx"]) {
    assert.doesNotMatch(source(path), /prefetch|router\.prefetch/, path);
  }
  const routeLoading = source("components/app/AppRouteLoading.tsx");
  assert.doesNotMatch(routeLoading, /export function (InsightsLoading|DevelopmentLoading|SettingsLoading)\(/, "no stand-in left to drift");
});

test("primary loading compositions are static, accessible, and destination-specific", () => {
  const file = source("components/app/AppRouteLoading.tsx");

  assert.match(file, /role="status"/);
  assert.match(file, /aria-live="polite"/);
  assert.match(file, /data-route-loading=\{label\}/);
  assert.match(file, /motion-safe:animate-pulse/);

  for (const [, component] of boundaries) {
    assert.match(file, new RegExp(`export function ${component}\\(`), component);
  }

  // Route-specific structural anchors: dashboard, table, the Playbook shell while its
  // design is replaced, and the coach cards.
  for (const marker of [
    '<LoadingRegion label="Home"',
    '<PageHeading label="Accounts"',
    '<PageHeading label="Trades"',
    '<LoadingRegion label="Playbook"',
    "aspect-[454/525]",
  ]) {
    assert.ok(file.includes(marker), `missing destination structure: ${marker}`);
  }

  assert.doesNotMatch(file, /@\/lib\/auth|@\/lib\/firestore|firebase|cookies\(|headers\(/);
  assert.doesNotMatch(file, /account\.name|user\.name|trade\.|email/);
});
