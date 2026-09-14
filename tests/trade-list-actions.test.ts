import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The real note rules, so the action is tested against what actually ships.
import * as tradeNotes from "../lib/trading/trade-notes.ts";

/**
 * The two Server Actions the trades list added: editing a note in place, and deleting
 * a selection.
 *
 * Both run for real here, with only their session, repository and Next boundaries
 * replaced — so what is exercised is the actual ownership check, the actual reuse of
 * updateTrade and deleteTrade, and the actual cascade into screenshot cleanup.
 *
 * The properties worth guarding are the ones that would be expensive to get wrong:
 * a note edit must never create a second trade, and a bulk delete must never become a
 * shortcut that skips what the single delete does.
 */
interface StoredTrade {
  id: string;
  revision: number;
  accountId: string;
  symbol: string;
  direction: string;
  tradingDay: string;
  market: string;
  instrument: unknown;
  executions: unknown[];
  otherFeesMinor: number;
  reportedNetPnlMinor: number | null;
  journal: { notes: string | null; tags: string[] };
  source: string;
  importId: string | null;
  grouping: unknown;
  pnlMethod: string;
}

function trade(overrides: Partial<StoredTrade> = {}): StoredTrade {
  return {
    id: "trade-1",
    revision: 3,
    accountId: "account-1",
    symbol: "NVDA",
    direction: "long",
    tradingDay: "2026-07-15",
    market: "stocks",
    instrument: { market: "stocks", settlementCurrency: "USD" },
    executions: [{ sequence: 0, side: "buy" }],
    otherFeesMinor: 125,
    reportedNetPnlMinor: null,
    journal: { notes: null, tags: ["momentum"] },
    source: "manual",
    importId: null,
    grouping: { strategy: "manual", version: 1 },
    pnlMethod: "weighted-average",
    ...overrides,
  };
}

function harness(trades: StoredTrade[] = [trade()]) {
  const store = new Map(trades.map((t) => [t.id, structuredClone(t)]));
  const calls = {
    updates: [] as { tradeId: string; input: Record<string, unknown>; revision: number }[],
    creates: 0,
    deletes: [] as string[],
    purges: [] as string[],
    revalidated: [] as string[],
    redirects: [] as string[],
  };
  let deleteFailure: ((id: string) => Error | null) | null = null;
  let purgeFailure: ((id: string) => Error | null) | null = null;

  class MalformedTradeError extends Error {}
  class TradeConflictError extends Error {}
  let conflictOnUpdate = false;

  const modules: Record<string, unknown> = {
    "next/cache": { revalidatePath: (path: string) => calls.revalidated.push(path) },
    "next/navigation": {
      redirect: (path: string) => {
        calls.redirects.push(path);
        throw new Error(`redirect:${path}`);
      },
    },
    "@/lib/auth/session": { getSessionUser: async () => ({ uid: "owner" }) },
    "@/lib/firestore/accounts": { getAccount: async () => ({ id: "account-1" }) },
    "@/lib/firestore/trades": {
      MalformedTradeError,
      TradeConflictError,
      // Rooted at the uid, so another trader's id is simply absent.
      getTrade: async (uid: string, tradeId: string) =>
        uid === "owner" ? (store.get(tradeId) ?? null) : null,
      getTradeForCreateRequest: async () => null,
      createTrade: async () => {
        calls.creates += 1;
        return "should-never-happen";
      },
      updateTrade: async (
        _uid: string,
        tradeId: string,
        input: Record<string, unknown>,
        revision: number,
      ) => {
        if (conflictOnUpdate) throw new TradeConflictError("Trade changed since it was read.");
        calls.updates.push({ tradeId, input, revision });
        const existing = store.get(tradeId)!;
        store.set(tradeId, {
          ...existing,
          revision: existing.revision + 1,
          journal: (input.journal as StoredTrade["journal"]) ?? existing.journal,
        });
      },
      deleteTrade: async (_uid: string, tradeId: string) => {
        const failure = deleteFailure?.(tradeId);
        if (failure) throw failure;
        calls.deletes.push(tradeId);
        store.delete(tradeId);
      },
    },
    "@/lib/firestore/screenshots": {
      ScreenshotStorageError: class extends Error {},
      abandonScreenshotUpload: async () => {},
      deleteScreenshot: async () => {},
      finalizeScreenshotUpload: async () => ({ ok: true }),
      purgeTradeScreenshots: async (_uid: string, tradeId: string) => {
        const failure = purgeFailure?.(tradeId);
        if (failure) throw failure;
        calls.purges.push(tradeId);
        return { removed: 1, orphanedPrefix: null };
      },
      reserveScreenshotUpload: async () => ({ ok: true }),
      signScreenshot: async () => null,
    },
    "@/lib/trading/accounts": {
      CAPITAL_KIND_LABELS: { cash: "Cash", funded: "Funded", evaluation: "Evaluation" },
      accountDisplayName: (account: { id: string }) => account.id,
    },
    "@/lib/trading/screenshots": { describeRefusal: (r: { reason: string }) => r.reason },
    "@/lib/trading/trade-entry": { buildTradeEntry: () => ({ ok: true, input: {}, notices: [] }) },
    "@/lib/trading/markets": { isMarket: (value: unknown) => value === "stocks" },
    "@/lib/trading/trade-request": { isTradeCreateRequestId: () => true },
    "@/lib/trading/trades": {},
    /*
     * The review layer, registered rather than waved through. The action imports these
     * because saving a review is a trades action; stubbing them keeps this suite about
     * the action's own behaviour without letting an unnoticed new dependency in.
     */
    "@/lib/firestore/reviews": {
      MalformedReviewError: class extends Error {},
      ReviewConflictError: class extends Error {},
      ReviewTradeMissingError: class extends Error {},
      saveReview: async () => {},
    },
    "@/lib/trading/review": {
      validateReviewInput: () => ({ ok: false, errors: {}, message: "not under test" }),
    },
    "@/lib/trading/trade-notes": tradeNotes,
  };

  /*
   * Arrays the action returns are created inside the VM realm, so they do not share a
   * prototype with this file's. Assertions copy them into host arrays first — an
   * artefact of the harness, not of the code under test.
   */
  const source = readFileSync(new URL("../app/app/trades/actions.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports: Record<string, unknown> = {};
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected dependency ${name}`);
      return modules[name];
    },
    console: { error: () => {} },
  });

  return {
    actions: exports as {
      updateTradeNoteAction: (
        tradeId: string,
        note: string,
      ) => Promise<{ ok: true } | { ok: false; message: string; conflict?: boolean }>;
      deleteTradesAction: (
        ids: string[],
      ) => Promise<{ deleted: string[]; failed: { id: string; message: string }[] }>;
    },
    store,
    calls,
    failDeleteFor: (fn: (id: string) => Error | null) => void (deleteFailure = fn),
    failPurgeFor: (fn: (id: string) => Error | null) => void (purgeFailure = fn),
    causeConflict: () => void (conflictOnUpdate = true),
  };
}

/* ───────────────────────────────────────────────────────────────── notes ───── */

describe("editing a note from the trade page", () => {
  it("adds a note to a trade that had none", async () => {
    const h = harness();
    const result = await h.actions.updateTradeNoteAction("trade-1", "Waited for the retest.");

    assert.ok(result.ok);
    assert.equal(h.calls.updates.length, 1);
    assert.equal(
      (h.calls.updates[0].input.journal as { notes: string }).notes,
      "Waited for the retest.",
    );
  });

  it("replaces an existing note", async () => {
    const h = harness([trade({ journal: { notes: "old thinking", tags: [] } })]);
    await h.actions.updateTradeNoteAction("trade-1", "new thinking");

    assert.equal((h.calls.updates[0].input.journal as { notes: string }).notes, "new thinking");
  });

  /* The whole risk of a second write path: it must never become a second trade. */
  it("updates the existing trade and never creates another", async () => {
    const h = harness();
    await h.actions.updateTradeNoteAction("trade-1", "a note");

    assert.equal(h.calls.creates, 0);
    assert.equal(h.calls.updates[0].tradeId, "trade-1");
    assert.equal(h.store.size, 1);
  });

  it("saves against the revision it read, so a concurrent edit is caught", async () => {
    const h = harness([trade({ revision: 7 })]);
    await h.actions.updateTradeNoteAction("trade-1", "a note");
    assert.equal(h.calls.updates[0].revision, 7);
  });

  it("reports a conflict instead of overwriting somebody's newer edit", async () => {
    const h = harness();
    h.causeConflict();
    const result = await h.actions.updateTradeNoteAction("trade-1", "a note");

    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.conflict);
    assert.equal(h.calls.updates.length, 0);
  });

  it("clears the note when the box is emptied", async () => {
    const h = harness([trade({ journal: { notes: "something", tags: [] } })]);
    const result = await h.actions.updateTradeNoteAction("trade-1", "   ");

    assert.ok(result.ok);
    assert.equal((h.calls.updates[0].input.journal as { notes: null }).notes, null);
  });

  it("keeps the rest of the journal when only the note changes", async () => {
    const h = harness([trade({ journal: { notes: null, tags: ["momentum"] } })]);
    await h.actions.updateTradeNoteAction("trade-1", "a note");

    const journal = h.calls.updates[0].input.journal as { notes: string; tags: string[] };
    assert.deepEqual(journal.tags, ["momentum"]);
  });

  /*
   * Everything except the note is rebuilt from the stored trade, so a request cannot
   * smuggle a price or an account through the notes field.
   */
  it("rebuilds every other field from what is stored", async () => {
    const h = harness();
    await h.actions.updateTradeNoteAction("trade-1", "a note");

    const input = h.calls.updates[0].input;
    assert.equal(input.accountId, "account-1");
    assert.equal(input.symbol, "NVDA");
    assert.equal(input.otherFeesMinor, 125);
    assert.equal(input.source, "manual");
    assert.deepEqual(input.executions, [{ sequence: 0, side: "buy" }]);
  });

  it("refuses a trade that is not the caller's", async () => {
    const h = harness();
    const result = await h.actions.updateTradeNoteAction("someone-elses-trade", "a note");

    assert.equal(result.ok, false);
    assert.equal(h.calls.updates.length, 0);
  });

  it("refuses a malformed id before looking anything up", async () => {
    const h = harness();
    for (const id of ["../../etc", "a/b", "", "x".repeat(65)]) {
      const result = await h.actions.updateTradeNoteAction(id, "a note");
      assert.equal(result.ok, false, id);
    }
    assert.equal(h.calls.updates.length, 0);
  });

  it("refuses a note past the limit rather than truncating it", async () => {
    const h = harness();
    const result = await h.actions.updateTradeNoteAction("trade-1", "x".repeat(5001));

    assert.equal(result.ok, false);
    assert.equal(h.calls.updates.length, 0);
  });

  it("refreshes the trade page after a successful save", async () => {
    const h = harness();
    await h.actions.updateTradeNoteAction("trade-1", "a note");
    assert.ok(h.calls.revalidated.includes("/app/trades/trade-1"));
  });
});

/* ───────────────────────────────────────────────────────────── deletion ───── */

describe("deleting a selection from the list", () => {
  const three = () => [trade({ id: "t1" }), trade({ id: "t2" }), trade({ id: "t3" })];

  it("deletes one selected trade", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["t2"]);

    assert.deepEqual([...result.deleted], ["t2"]);
    assert.deepEqual([...result.failed], []);
    assert.deepEqual(h.calls.deletes, ["t2"]);
  });

  it("deletes several", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["t1", "t3"]);

    assert.deepEqual([...result.deleted], ["t1", "t3"]);
    assert.equal(h.store.has("t2"), true);
  });

  /* The same cascade the single delete performs, once per trade. */
  it("removes each trade's screenshots and storage objects", async () => {
    const h = harness(three());
    await h.actions.deleteTradesAction(["t1", "t2"]);

    assert.deepEqual(h.calls.purges, ["t1", "t2"]);
  });

  it("cascades after the trade is gone, never before", async () => {
    const h = harness(three());
    const order: string[] = [];
    h.failDeleteFor((id) => {
      order.push(`delete:${id}`);
      return null;
    });
    h.failPurgeFor((id) => {
      order.push(`purge:${id}`);
      return null;
    });
    await h.actions.deleteTradesAction(["t1"]);

    assert.deepEqual(order, ["delete:t1", "purge:t1"]);
  });

  it("leaves the trades that were not selected alone", async () => {
    const h = harness(three());
    await h.actions.deleteTradesAction(["t1"]);

    assert.deepEqual([...h.store.keys()], ["t2", "t3"]);
  });

  it("refuses an id that is not the caller's, without touching the others", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["t1", "not-mine"]);

    assert.deepEqual([...result.deleted], ["t1"]);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].id, "not-mine");
    assert.deepEqual(h.calls.deletes, ["t1"]);
  });

  it("drops malformed ids rather than looking them up", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["../../etc/passwd", "t1", "a/b"]);

    assert.deepEqual([...result.deleted], ["t1"]);
    assert.deepEqual([...result.failed], []);
  });

  it("deletes a trade once even if it is listed twice", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["t1", "t1"]);

    assert.deepEqual([...result.deleted], ["t1"]);
    assert.deepEqual(h.calls.deletes, ["t1"]);
  });

  it("does nothing at all for an empty selection", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction([]);

    assert.deepEqual([...result.deleted], []);
    assert.deepEqual(h.calls.deletes, []);
    assert.deepEqual(h.calls.revalidated, []);
  });

  it("caps how many one call may destroy", async () => {
    const many = Array.from({ length: 80 }, (_, i) => trade({ id: `t${i}` }));
    const h = harness(many);
    const result = await h.actions.deleteTradesAction(many.map((t) => t.id));

    assert.equal(result.deleted.length, 50);
    assert.equal(h.store.size, 30);
  });

  /*
   * Partial failure is the case worth designing for: one trade refusing to delete must
   * not abort the rest, and must not be reported as gone.
   */
  it("keeps going when one fails, and says which", async () => {
    const h = harness(three());
    h.failDeleteFor((id) => (id === "t2" ? new Error("bucket unavailable") : null));

    const result = await h.actions.deleteTradesAction(["t1", "t2", "t3"]);

    assert.deepEqual([...result.deleted], ["t1", "t3"]);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].id, "t2");
    assert.ok(result.failed[0].message.length > 0);
    // The one that failed is still there.
    assert.equal(h.store.has("t2"), true);
  });

  it("never reports a trade as deleted when its deletion threw", async () => {
    const h = harness(three());
    h.failDeleteFor(() => new Error("no"));

    const result = await h.actions.deleteTradesAction(["t1", "t2"]);
    assert.deepEqual([...result.deleted], []);
    assert.equal(result.failed.length, 2);
  });

  /*
   * A bucket that is briefly unreachable must not stop a trader deleting their own
   * trade. The trade goes; the orphan is logged by the cascade rather than surfaced as
   * a failure the trader can do nothing about.
   */
  it("still deletes the trade when only the storage cleanup fails", async () => {
    const h = harness(three());
    h.failPurgeFor((id) => (id === "t1" ? new Error("bucket unavailable") : null));

    const result = await h.actions.deleteTradesAction(["t1"]);

    assert.deepEqual([...result.deleted], ["t1"]);
    assert.deepEqual([...result.failed], []);
    assert.equal(h.store.has("t1"), false);
  });

  it("refreshes the list only when something actually went", async () => {
    const h = harness(three());
    await h.actions.deleteTradesAction(["t1"]);
    assert.ok(h.calls.revalidated.includes("/app/trades"));

    const untouched = harness(three());
    await untouched.actions.deleteTradesAction(["not-mine"]);
    assert.deepEqual(untouched.calls.revalidated, []);
  });

  it("refreshes the accounts the deleted trades belonged to", async () => {
    const h = harness(three());
    await h.actions.deleteTradesAction(["t1", "t2"]);
    assert.ok(h.calls.revalidated.includes("/app/accounts/account-1"));
  });
});
