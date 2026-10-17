import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";

/*
 * Every server action is a public POST endpoint, so the trial-ended screen alone cannot keep a
 * locked trader out of paid work: a request can skip it. This test holds the app to one rule.
 * Each exported action either refuses a trader without paid access (lib/billing/access:
 * paidAccessRefusal, requirePaidAccess or getBillingAccess) or is named below as open, with the
 * reason it stays open. A new action, or a new server-action file, fails here until someone
 * decides which it is.
 *
 * What stays open: reading, deleting your own data (removing it is always allowed), view
 * preferences, recalculations that only restate existing trades, Coach setup answers (the
 * same choices Settings offers), and anything Settings and billing need.
 */

const CHECK = /\b(paidAccessRefusal|requirePaidAccess|getBillingAccess)\(/;

/** Actions that stay open, by file, each with its reason. */
const OPEN: Record<string, Record<string, string>> = {
  "app/app/accounts/actions.ts": {
    rebuildAccountDaysAction: "recalculation that only restates existing trades",
    deleteAccountAction: "deleting your own data",
    setScopeAction: "view preference",
  },
  "app/app/calendar/actions.ts": {
    deleteEventAction: "deleting your own data",
    deleteNoteAction: "deleting your own data",
  },
  "app/app/calendar/review-actions.ts": { readDayReviewsAction: "read" },
  "app/app/development/actions.ts": {},
  "app/app/finance/actions.ts": {
    deleteEntryAction: "deleting your own data",
    deleteEvaluationAction: "deleting your own data",
    deleteAllocationAction: "deleting your own data",
  },
  "app/app/playbook/actions.ts": {
    deleteSetupAction: "deleting your own data",
    abandonExampleAction: "cleans up an unfinished upload",
    deleteExampleAction: "deleting your own data",
    signExampleAction: "read (a signed link to view a chart already stored)",
  },
  "app/app/trades/actions.ts": {
    deleteTradeAction: "deleting your own data",
    deleteTradesAction: "deleting your own data",
    abandonScreenshotAction: "cleans up an unfinished upload",
    deleteScreenshotAction: "deleting your own data",
    signScreenshotOriginalAction: "read (a signed link to view a screenshot already stored)",
  },
  "app/app/trades/[tradeId]/journal-actions.ts": { loadJournalAction: "read" },
  "app/app/ai-coach/actions.ts": {
    chooseCoachAction: "Coach setup answer, the same choice Settings offers",
    saveStageAction: "Coach setup answer",
    confirmBriefAction: "Coach setup answer",
  },
  "app/app/ai-coach/conversation-actions.ts": {
    deleteConversationAction: "deleting your own data",
    pinConversationAction: "pinning costs no generation (Coach directive)",
    listConversationsAction: "read (opening history costs no generation)",
    subjectChoicesAction: "read",
  },
  "app/app/trades/import/actions.ts": { importJobStatusAction: "read" },
  "app/app/trades/import/batch-actions.ts": {},
  "app/app/trades/import/learning-actions.ts": {},
  "app/app/trades/import/platform-actions.ts": { readImportPlatformAction: "read: uid comes only from the session and it returns only that trader's own session platform choice" },
  "app/app/trades/import/enrichment-actions.ts": {
    listEnrichmentUnitsAction: "read",
    readEnrichmentPreviewAction: "read",
    readEnrichmentReceiptAction: "read",
  },
  "app/app/trades/import/handoff-actions.ts": { readImportSessionHandoffAction: "read" },
  "app/app/trades/import/inspection-actions.ts": { getImportSessionInspectionAction: "read" },
  "app/app/trades/import/job-actions.ts": {
    getImportJobProgressAction: "read",
    listImportJobPageAction: "read",
    getArchivedImportSessionAction: "read",
  },
  "app/app/trades/import/mapping-actions.ts": {
    readImportMappingAction: "read",
    listImportMappingsAction: "read",
    removeImportMappingAction: "deleting your own data",
  },
  "app/app/trades/import/preset-actions.ts": { listImportProviderPresetsAction: "read" },
  "app/app/trades/import/preview-actions.ts": {
    readImportSessionPreviewAction: "read",
    readImportSessionPreviewPageAction: "read",
  },
  "app/app/trades/import/recovery-actions.ts": { getImportSessionPreviewRecoveryAction: "read" },
  "app/app/trades/import/workflow-actions.ts": {
    getImportSessionAction: "read",
    listImportSessionsAction: "read",
    removeImportSessionAction: "deleting your own data",
    getImportSessionReviewAction: "read",
  },
};

/** Exported actions that only hand off to checked ones, and the ones they may hand off to. */
const DISPATCHERS: Record<string, Record<string, string[]>> = {
  "app/app/trades/import/actions.ts": { importAction: ["resumeImportAction", "commitImportAction", "previewImportAction"] },
};

/** Paid work that is not exported but is reached through an exported dispatcher. */
const INTERNAL_PAID: Record<string, string[]> = {
  "app/app/trades/import/actions.ts": ["resumeImportAction"],
};

/**
 * Server-action files that are open as a whole, or checked on their own terms elsewhere.
 * Every "use server" file in app/ and lib/ must be either here or in OPEN above.
 */
const WHOLE_FILE: Record<string, string> = {
  "app/app/settings/actions.ts": "Settings stays open after the trial (billing, account, export, deletion)",
  "lib/billing/actions.ts": "dismissing a trial reminder",
  "app/app/insights/actions.ts": "checked (getBillingAccess before any generation); tests/billing-switch",
  "app/app/(home)/day-note-actions.ts": "checked (getBillingAccess before any generation); tests/billing-switch",
  "app/app/trial-note-actions.ts": "runs only for traders whose trial has ended; tests/trial-note",
  "app/dev/app-check/scenario-action.ts": "development only",
  "app/dev/app-check/server-probe-action.ts": "development only",
  "app/dev/coach-qa/seed-action.ts": "development only",
  "app/dev/insights-qa/seed-action.ts": "development only",
  /* SUP-001: support stays open after a trial ends, so a locked-out trader can still reach a person. */
  "app/app/support/actions.ts": "support (Ask Sophia, Talk to a person) stays open; tests/support-*",
  "app/app/admin/support/actions.ts": "support admin only, checked on every action; tests/support-admin",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Each named async function in a file and its source, up to the next top-level function. */
function functions(source: string): Map<string, { exported: boolean; body: string }> {
  const found = new Map<string, { exported: boolean; body: string }>();
  const head = /^(export )?async function (\w+)\(/gm;
  const starts = [...source.matchAll(head)];
  starts.forEach((match, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : source.length;
    found.set(match[2], { exported: Boolean(match[1]), body: source.slice(match.index, end) });
  });
  return found;
}

describe("every paid server action refuses a trader without paid access", () => {
  delete process.env.BILLING_EXEMPT_EMAILS; // real exempt module, nobody exempt
  it("both import batch actions throw PaidAccessRequired before reading input or running the batch", async () => {
    const calls: string[] = [];
    const billing = loadLearningAction("lib/billing/access.ts", {
      "server-only": {},
      "node:crypto": {},
      "react": { cache: (fn: unknown) => fn },
      "@/lib/auth/admin": {},
      "@/lib/firestore/admin": {},
      "@/lib/billing/enabled": { billingEnabled: () => true },
      "@/lib/billing/exempt": loadLearningAction("lib/billing/exempt.ts", {}),
      /* COACH-CAP-001: lib/billing/access reads the trial cap's pure decisions (lib/coach-cap). */
      "@/lib/coach-cap": loadLearningAction("lib/coach-cap.ts", { "./coach-cap-copy.ts": loadLearningAction("lib/coach-cap-copy.ts", {}) }),
      "@/lib/firestore/billing": {
        getBillingRecord: async (uid: string) => {
          calls.push(`paid:${uid}`);
          return { trialStartedAtMs: 0, dismissedNotices: [] };
        },
        subscriptionFacts: () => null,
      },
      "@/lib/billing/entitlement": {
        resolveAccess: () => ({ hasPaidAccess: false }),
        noticeToShow: () => null,
      },
    }) as unknown as typeof import("../lib/billing/access.ts");
    const actions = loadLearningAction("app/app/trades/import/batch-actions.ts", {
      "@/lib/auth/session": { getSessionUser: async () => { calls.push("session"); return { uid: "unpaid-trader" }; } },
      "@/lib/billing/access": billing,
      "@/lib/server/import-review-batch": { applyImportSessionReviewBatchForUser: async () => { assert.fail("unpaid batch must not run"); } },
    });
    const input = new Proxy({}, { get() { assert.fail("unpaid input must not be read"); } });
    for (const name of ["applyImportDraftBatchAction", "confirmImportDetailsBatchAction"]) {
      calls.length = 0;
      await assert.rejects(actions[name]!(input), billing.PaidAccessRequired);
      assert.deepEqual(calls, ["session", "paid:unpaid-trader"]);
    }
  });

  it("the shared import layout action throws PaidAccessRequired before reading input or offering the layout", async () => {
    const calls: string[] = [];
    const billing = loadLearningAction("lib/billing/access.ts", {
      "server-only": {},
      "node:crypto": {},
      "react": { cache: (fn: unknown) => fn },
      "@/lib/auth/admin": {},
      "@/lib/firestore/admin": {},
      "@/lib/billing/enabled": { billingEnabled: () => true },
      "@/lib/billing/exempt": loadLearningAction("lib/billing/exempt.ts", {}),
      /* COACH-CAP-001: lib/billing/access reads the trial cap's pure decisions (lib/coach-cap). */
      "@/lib/coach-cap": loadLearningAction("lib/coach-cap.ts", { "./coach-cap-copy.ts": loadLearningAction("lib/coach-cap-copy.ts", {}) }),
      "@/lib/firestore/billing": {
        getBillingRecord: async (uid: string) => {
          calls.push(`paid:${uid}`);
          return { trialStartedAtMs: 0, dismissedNotices: [] };
        },
        subscriptionFacts: () => null,
      },
      "@/lib/billing/entitlement": {
        resolveAccess: () => ({ hasPaidAccess: false }),
        noticeToShow: () => null,
      },
    }) as unknown as typeof import("../lib/billing/access.ts");
    const actions = loadLearningAction("app/app/trades/import/learning-actions.ts", {
      "@/lib/auth/session": { getSessionUser: async () => { calls.push("session"); return { uid: "unpaid-trader" }; } },
      "@/lib/billing/access": billing,
      "@/lib/firestore/import-learning": { offerSharedImportLayout: async () => { assert.fail("unpaid layout offer must not run"); } },
    });
    const input = new Proxy({}, { get() { assert.fail("unpaid input must not be read"); } });
    await assert.rejects(actions.offerSharedImportLayoutAction!(input), billing.PaidAccessRequired);
    assert.deepEqual(calls, ["session", "paid:unpaid-trader"]);
  });

  for (const [file, open] of Object.entries(OPEN)) {
    it(`${file}: every action is checked or named as open`, () => {
      const actions = functions(readFileSync(file, "utf8"));
      const exported = [...actions].filter(([, fn]) => fn.exported);
      assert.ok(exported.length > 0, `${file} has no exported actions`);

      for (const name of Object.keys(open)) {
        assert.ok(actions.has(name), `${file}: open action ${name} no longer exists; update this test`);
      }
      for (const [name, fn] of exported) {
        if (name in open) continue;
        const targets = DISPATCHERS[file]?.[name];
        if (targets) {
          const calls = [...fn.body.matchAll(/\b(\w+Action)\(/g)].map((m) => m[1]).filter((called) => called !== name);
          assert.ok(calls.length > 0 && calls.every((called) => targets.includes(called)), `${file}: ${name} may only hand off to ${targets.join(", ")}`);
          for (const target of targets) assert.match(actions.get(target)?.body ?? "", CHECK, `${file}: ${target} must refuse a trader without paid access`);
          continue;
        }
        assert.match(fn.body, CHECK, `${file}: ${name} must refuse a trader without paid access, or be named open here with a reason`);
      }
      for (const name of INTERNAL_PAID[file] ?? []) {
        assert.match(actions.get(name)?.body ?? "", CHECK, `${file}: ${name} must refuse a trader without paid access`);
      }
    });
  }

  it("the check comes right after the session check, before the action does anything else", () => {
    for (const file of Object.keys(OPEN)) {
      for (const [name, fn] of functions(readFileSync(file, "utf8"))) {
        if (!fn.exported || name in OPEN[file] || DISPATCHERS[file]?.[name]) continue;
        const session = fn.body.search(/getSessionUser\(\)|requireUid\(\)|requireTrader\(\)|owned\(form\)/);
        const check = fn.body.search(CHECK);
        assert.ok(session >= 0 && check > session, `${file}: ${name} checks paid access after its session check`);
        const between = fn.body.slice(session, check);
        assert.doesNotMatch(between, /\bawait (?!requireUid|requireTrader|getSessionUser|owned|paidAccessRefusal|requirePaidAccess|getBillingAccess)\w/, `${file}: ${name} does other work before the paid check`);
      }
    }
  });

  it("the trade page's inline action only deletes, so it stays open", () => {
    const page = readFileSync("app/app/trades/[tradeId]/page.tsx", "utf8");
    const inline = [...page.matchAll(/async function (\w+)\([^)]*\)\s*\{\s*["']use server["'];([\s\S]*?)\n  \}/g)];
    assert.equal(inline.length, 1, "expected exactly one inline server action on the trade page");
    assert.match(inline[0][2], /return deleteTradeAction\(/);
  });

  it("no server-action file is left unclassified", () => {
    const files = [...walk("app"), ...walk("lib")].filter((file) => /^\s*["']use server["'];/m.test(readFileSync(file, "utf8").split("\n").slice(0, 3).join("\n")));
    const known = new Set([...Object.keys(OPEN), ...Object.keys(WHOLE_FILE)]);
    for (const file of files) {
      assert.ok(known.has(file), `${file} is a new server-action file: classify it in tests/paid-actions.test.ts`);
    }
  });

  it("the open list stays small and every entry gives a reason", () => {
    for (const [file, open] of Object.entries(OPEN)) {
      for (const [name, reason] of Object.entries(open)) {
        assert.ok(reason.length > 3, `${file}: ${name} needs a reason`);
      }
    }
  });
});
