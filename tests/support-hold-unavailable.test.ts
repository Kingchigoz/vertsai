import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as jsx from "react/jsx-runtime";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as copy from "../lib/support/copy.ts";
import * as holdStatus from "../lib/support/hold-status.ts";
import * as lifecycle from "../lib/support/lifecycle.ts";
import * as model from "../lib/support/model.ts";
import * as service from "../lib/support/service.ts";
import * as queuePage from "../lib/support/queue-page.ts";
import type { TombstoneLog } from "../lib/support/deletion-log.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const REASON = "[support-admin] deletion-log-unavailable";
const ACTIONS = "app/app/admin/support/actions.ts";
const HOLD_ACTIONS = ["placeHoldAction", "liftHoldAction", "reapplyHoldAction", "liftOutOfSyncHoldAction", "markHoldReviewedAction"];
type Mem = ReturnType<typeof memoryContext>;

async function fixture(held = false, deleted = false) {
  const m = memoryContext();
  const mem = memoryLog();
  const issue = await service.talkToPerson(m.ctx, { uid: "trader", email: "trader@example.test" }, { chatId: null, category: "other", summary: "Please help" });
  if (held) await service.placeIssueHold(m.ctx, mem.log, admin(), issue.id, "chargeback");
  if (deleted) m.put("supportIssues", { ...m.col("supportIssues").get(issue.id)!, accountDeleted: true, accountDeletedAt: m.now });
  m.writes.length = 0;
  return { m, mem, issue };
}

function actions(m: Mem, createLog: () => TombstoneLog) {
  return loadLearningAction(ACTIONS, {
    "next/cache": { revalidatePath: () => {} },
    "@/lib/support/admin-gate": { requireSupportAdmin: async () => admin() },
    "@/lib/support/admin-config": {},
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: createLog },
    "@/lib/support/firestore-store": { supportContext: () => m.ctx },
    "@/lib/support/lifecycle": lifecycle,
    "@/lib/support/hold-status": holdStatus,
    "@/lib/support/service": service,
  });
}

function page(path: string, m: Mem, createLog: () => TombstoneLog, observed: Partial<typeof service> = {}) {
  return loadLearningAction(path, {
    "react/jsx-runtime": jsx,
    "next/link": { default: "a" },
    "next/navigation": { notFound: () => assert.fail("existing issue must render") },
    "@/components/layout/AppPage": { AppPage: "main" },
    "@/components/ui/Button": { Button: "button" },
    "@/components/ui/Card": { Card: "section" },
    "@/lib/support/admin-gate": { requireSupportAdminPage: async () => admin() },
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: createLog },
    "@/lib/support/firestore-store": { supportContext: () => m.ctx },
    "@/lib/support/copy": copy,
    "@/lib/support/hold-status": holdStatus,
    "@/lib/support/model": model,
    "@/lib/support/service": { ...service, ...observed },
    "@/lib/support/queue-page": queuePage,
    "../actions": actions(m, createLog),
  }) as unknown as { default: (props: unknown) => Promise<ReactElement> };
}

async function oneLog(work: () => Promise<void>) {
  const saved = console.error;
  const lines: unknown[][] = [];
  console.error = (...args: unknown[]) => { lines.push(args); };
  try {
    await work();
    assert.deepEqual(lines, [[REASON]], "one fixed-code log only, with no raw error or identifiers");
  } finally {
    console.error = saved;
  }
}

const form = (id: string) => {
  const data = new FormData();
  data.set("issueId", id);
  data.set("reason", "chargeback");
  return data;
};

describe("QA-F001: deletion-log unavailable fails closed", () => {
  for (const code of [5, 14, "unexpected"]) {
    const fail = async (): Promise<never> => { throw Object.assign(new Error("private/path trader@example.test issue-secret"), { code }); };

    it(`${code}: queue renders with a notice and unknown comparisons/counts, and keeps pagination`, async () => {
      const { m, mem, issue } = await fixture(true);
      for (let n = 0; n < 50; n++) m.put("supportIssues", { ...m.col("supportIssues").get(issue.id)!, id: `queue-${n}`, holdReason: null });
      let reads = 0;
      const createLog = () => ({ ...mem.log, listHolds: () => { reads++; return fail(); } });
      await oneLog(async () => {
        const loaded = page("app/app/admin/support/page.tsx", m, createLog, {
          listQueue: async (...args) => {
            assert.equal(args[2], undefined, "no empty map substituted for an unavailable database");
            const queue = await service.listQueue(...args);
            assert.equal(queue.holdsAvailable, false);
            assert.equal(queue.counts.holdsOutOfSync, null);
            assert.equal(queue.counts.activeHoldCopiesWithoutRecord, null);
            assert.ok(queue.rows.every((r) => r.holdSync === null && !r.holdOutOfSync));
            return queue;
          },
        });
        const html = renderToStaticMarkup(await loaded.default({ searchParams: Promise.resolve({}) }));
        assert.match(html, /<table/);
        assert.match(html, /51 issues/);
        assert.match(html, /Next 50/);
        assert.match(html, /href="\/app\/admin\/support\/queue-/);
        assert.ok(html.includes(copy.HOLD_STATUS_UNAVAILABLE));
        assert.doesNotMatch(html, /in sync|out of sync|active hold copies/);
      });
      assert.equal(reads, 1);
    });

    for (const held of [false, true]) {
      it(`${code}: ${held ? "held" : "unheld"} issue detail renders; hold buttons disabled, reply still enabled`, async () => {
        const { m, mem, issue } = await fixture(held);
        let reads = 0;
        const createLog = () => ({ ...mem.log, getHold: () => { reads++; return fail(); } });
        await oneLog(async () => {
          const loaded = page("app/app/admin/support/[issueId]/page.tsx", m, createLog, {
            adminIssueView: async (...args) => {
              assert.equal(args[3], false, "detail explicitly passes unknown hold status");
              const view = await service.adminIssueView(...args);
              assert.equal(view.row.holdSync, null);
              assert.equal(view.row.holdOutOfSync, false);
              return view;
            },
          });
          const html = renderToStaticMarkup(await loaded.default({ params: Promise.resolve({ issueId: issue.id }) }));
          assert.ok(html.includes(copy.HOLD_STATUS_UNAVAILABLE));
          assert.doesNotMatch(html, /in sync|out of sync|Re-apply hold|data-hold-out-of-sync/);
          const buttons = [...html.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)];
          for (const label of held ? ["Mark hold reviewed", "Lift hold"] : ["Place hold"]) {
            const button = buttons.find((b) => b[2] === label);
            assert.ok(button, `${label} shown`);
            assert.match(button[1]!, /disabled=""/, `${label} disabled`);
          }
          assert.doesNotMatch(buttons.find((b) => b[2] === "Send reply")![1]!, /disabled/);
        });
        assert.equal(reads, 1);
      });
    }

    it(`${code}: every hold action refuses before mutations, including records retained after account deletion`, async () => {
      for (const deleted of [false, true]) {
        const { m, mem, issue } = await fixture(true, deleted);
        const before = m.snapshot();
        const log = { ...mem.log, getHold: fail };
        const loaded = actions(m, () => log);
        for (const name of HOLD_ACTIONS) {
          await oneLog(async () => {
            await assert.rejects(loaded[name]!(form(issue.id)), { name: "SupportTransitionError", message: copy.HOLD_STATUS_UNAVAILABLE });
          });
          assert.equal(m.snapshot(), before, `${name} changes no issue, children, or audit`);
          assert.deepEqual(m.writes, []);
          assert.equal(mem.holds.get(issue.id)!.liftedAt, null);
          assert.equal(mem.entries.size, 0, "no deletion tombstone");
        }
        await loaded.acceptIssueAction!(form(issue.id));
        assert.equal(m.col("supportIssues").get(issue.id)!.status, "team on it", "ordinary queue actions still work");
      }
    });
  }

  it("healthy reads retain in-sync and mismatch detection; empty holds are available", async () => {
    const { m, mem, issue } = await fixture(true);
    const result = await holdStatus.loadHoldStatus(() => mem.log.listHolds());
    assert.equal(result.available, true);
    const queue = await service.listQueue(m.ctx, "all", result.value);
    assert.equal(queue.holdsAvailable, true);
    assert.equal(queue.rows[0]!.holdSync, "in sync");
    assert.equal(queue.counts.holdsOutOfSync, 0);
    const detail = await service.adminIssueView(m.ctx, issue.id, null, true);
    assert.equal(detail.row.holdOutOfSync, true);
    const empty = await holdStatus.loadHoldStatus(async () => new Map());
    assert.equal(empty.available, true);
    assert.equal((await service.listQueue(m.ctx, "all", empty.value)).counts.activeHoldCopiesWithoutRecord, 0);
  });

  it("synchronous database initialization errors also degrade pages and refuse actions without PII", async () => {
    const { m, issue } = await fixture();
    const createLog = (): TombstoneLog => { throw new Error("private database path"); };
    for (const path of ["app/app/admin/support/page.tsx", "app/app/admin/support/[issueId]/page.tsx"]) {
      await oneLog(async () => {
        const loaded = page(path, m, createLog);
        const html = renderToStaticMarkup(await loaded.default({ searchParams: Promise.resolve({}), params: Promise.resolve({ issueId: issue.id }) }));
        assert.ok(html.includes(copy.HOLD_STATUS_UNAVAILABLE));
      });
    }
    await oneLog(async () => {
      await assert.rejects(actions(m, createLog).placeHoldAction!(form(issue.id)), { message: copy.HOLD_STATUS_UNAVAILABLE });
    });
    assert.deepEqual(m.writes, []);
  });

  it("later deletion-log failures and failed compensation log only once and expose the fixed notice", async () => {
    const { m, mem, issue } = await fixture();
    const fail = async () => { throw new Error("private/path"); };
    // The record write fails after the copy is placed, then undoing that copy also fails.
    const ctx: typeof m.ctx = { ...m.ctx, store: { ...m.ctx.store, run: async () => { throw new Error("record write failed"); } } };
    await oneLog(async () => {
      const log = await holdStatus.requireAvailableHoldLog(() => ({ ...mem.log, deleteHold: fail }), issue.id);
      let reads = 0;
      ctx.store.run = async (work) => {
        if (reads++ > 0) throw new Error("record write failed");
        return m.ctx.store.run(work);
      };
      await assert.rejects(service.placeIssueHold(ctx, log, admin(), issue.id, "chargeback"), { message: copy.HOLD_STATUS_UNAVAILABLE });
    });
    await oneLog(async () => {
      const log = await holdStatus.requireAvailableHoldLog(() => ({ ...mem.log, putHold: fail }), issue.id);
      await assert.rejects(log.putHold(issue.id, mem.holds.get(issue.id)!), { message: copy.HOLD_STATUS_UNAVAILABLE });
      await assert.rejects(log.putHold(issue.id, mem.holds.get(issue.id)!), { message: copy.HOLD_STATUS_UNAVAILABLE });
    });
  });
});
