import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);

function source(path: string) {
  return readFileSync(new URL(path, root), "utf8");
}

const boundaries = [
  ["app/app/(home)/loading.tsx", "HomeLoading"],
  ["app/app/accounts/loading.tsx", "AccountsLoading"],
  ["app/app/trades/loading.tsx", "TradesLoading"],
  ["app/app/playbook/loading.tsx", "PlaybookLoading"],
  ["app/app/insights/loading.tsx", "InsightsLoading"],
  ["app/app/development/loading.tsx", "DevelopmentLoading"],
  ["app/app/ai-coach/choose/loading.tsx", "CoachLoading"],
  ["app/app/calendar/loading.tsx", "CalendarLoading"],
  ["app/app/settings/loading.tsx", "SettingsLoading"],
] as const;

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
  // design is replaced, current placeholders, current Development room, coach cards,
  // month grid, and settings rows.
  for (const marker of [
    "Discipline today. A better tomorrow.",
    '<PageHeading label="Accounts"',
    '<PageHeading label="Trades"',
    '<LoadingRegion label="Playbook"',
    "This section isn&apos;t built yet.",
    "What are you",
    "working on?",
    "aspect-[454/525]",
    "Array.from({ length: 35 }",
    "Appearance",
  ]) {
    assert.ok(file.includes(marker), `missing destination structure: ${marker}`);
  }

  assert.doesNotMatch(file, /@\/lib\/auth|@\/lib\/firestore|firebase|cookies\(|headers\(/);
  assert.doesNotMatch(file, /account\.name|user\.name|trade\.|email/);
});
