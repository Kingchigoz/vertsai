import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clearTradeDraft,
  clearTradeSubmissionDraft,
  parseTradeDraft,
  readActiveTradeSubmissionRequestId,
  readTradeDraftRaw,
  readTradeSubmissionDraftRaw,
  saveTradeDraft,
  saveTradeSubmissionDraft,
  takeTradeDraft,
} from "../lib/trade-draft.ts";
import { emptyTradeEntry } from "../lib/trading/trade-entry.ts";

/**
 * A half-written trade, carried across one detour and then destroyed.
 *
 * The two properties that matter are that it survives the round trip and that it never
 * outlives it. A draft that came back days later, over a form the trader had started
 * fresh, would be worse than losing it.
 */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const draft = () => ({
  ...emptyTradeEntry("acc-1", "stocks", "USD"),
  symbol: "NVDA",
  entryDate: "2026-07-15",
  entryTime: "09:35",
  entryPrice: "118.20",
  quantity: "500",
});

describe("carrying a draft across an account detour", () => {
  it("comes back exactly as it went", () => {
    const storage = fakeStorage();
    const written = draft();

    saveTradeDraft(written, storage);
    assert.deepEqual(takeTradeDraft(storage), written);
  });

  it("keeps the fill rows, which is the part a form cannot rebuild", () => {
    const storage = fakeStorage();
    const written = {
      ...draft(),
      mode: "fills" as const,
      fills: [
        { side: "buy", quantity: "100", price: "100", date: "2026-07-15", time: "09:35", fee: "1" },
        { side: "buy", quantity: "300", price: "102", date: "2026-07-15", time: "09:50", fee: "3" },
        { side: "sell", quantity: "400", price: "105", date: "2026-07-15", time: "11:02", fee: "4" },
      ],
    };

    saveTradeDraft(written, storage);
    const back = takeTradeDraft(storage);
    assert.equal(back?.fills.length, 3);
    assert.deepEqual(back?.fills, written.fills);
  });

  it("is destroyed by the read that used it", () => {
    const storage = fakeStorage();
    saveTradeDraft(draft(), storage);

    assert.ok(takeTradeDraft(storage));
    assert.equal(takeTradeDraft(storage), null);
    assert.equal(storage.map.size, 0);
  });

  it("can be discarded without being read", () => {
    const storage = fakeStorage();
    saveTradeDraft(draft(), storage);
    clearTradeDraft(storage);
    assert.equal(readTradeDraftRaw(storage), null);
  });

  it("reads as a stable value, so a render can subscribe to it", () => {
    const storage = fakeStorage();
    saveTradeDraft(draft(), storage);
    // Identical between calls, or a subscribed component would never settle.
    assert.equal(readTradeDraftRaw(storage), readTradeDraftRaw(storage));
  });
});

describe("recovering an interrupted Add Trade submission", () => {
  const firstRequest = "11111111-1111-4111-8111-111111111111";
  const nextRequest = "22222222-2222-4222-8222-222222222222";

  it("keeps every entered value under that save attempt until success", () => {
    const storage = fakeStorage();
    const written = draft();

    saveTradeSubmissionDraft(firstRequest, written, storage);
    assert.equal(readActiveTradeSubmissionRequestId(storage), firstRequest);
    assert.deepEqual(
      parseTradeDraft(readTradeSubmissionDraftRaw(firstRequest, storage)),
      written,
    );
    assert.equal(readTradeSubmissionDraftRaw(nextRequest, storage), null);

    clearTradeSubmissionDraft(firstRequest, storage);
    assert.equal(readTradeSubmissionDraftRaw(firstRequest, storage), null);
    assert.equal(readActiveTradeSubmissionRequestId(storage), null);
  });

  it("lets a fresh Add Trade visit resume the same interrupted request", () => {
    const storage = fakeStorage();
    saveTradeSubmissionDraft(firstRequest, draft(), storage);

    const resumedRequest = readActiveTradeSubmissionRequestId(storage);
    assert.equal(resumedRequest, firstRequest);
    assert.ok(parseTradeDraft(readTradeSubmissionDraftRaw(resumedRequest!, storage)));
  });

  it("does not collide with the account-creation detour draft", () => {
    const storage = fakeStorage();
    saveTradeDraft({ ...draft(), symbol: "ACCOUNT-DETOUR" }, storage);
    saveTradeSubmissionDraft(firstRequest, { ...draft(), symbol: "SUBMISSION" }, storage);

    assert.equal(takeTradeDraft(storage)?.symbol, "ACCOUNT-DETOUR");
    assert.equal(
      parseTradeDraft(readTradeSubmissionDraftRaw(firstRequest, storage))?.symbol,
      "SUBMISSION",
    );
  });
});

/*
 * The setup came later than drafts did, which is the whole reason it is treated more
 * gently than the fields that were always there.
 */
describe("the setup a half-written trade had chosen", () => {
  it("comes back with the rest of the draft", () => {
    const storage = fakeStorage();
    const written = { ...draft(), setupId: "setup-abc" };

    saveTradeDraft(written, storage);
    assert.deepEqual(takeTradeDraft(storage), written);
  });

  it("survives an interrupted submission the same way", () => {
    const storage = fakeStorage();
    const attempt = "6f1b9a02-0c3e-4d5a-9b7e-2a1f8c4d6e50";
    const written = { ...draft(), setupId: "setup-abc" };

    saveTradeSubmissionDraft(attempt, written, storage);
    assert.equal(readActiveTradeSubmissionRequestId(storage), attempt);
    assert.deepEqual(parseTradeDraft(readTradeSubmissionDraftRaw(attempt, storage)), written);

    clearTradeSubmissionDraft(attempt, storage);
    assert.equal(readTradeSubmissionDraftRaw(attempt, storage), null);
    assert.equal(readActiveTradeSubmissionRequestId(storage), null);
  });

  it("reads a draft written before setups existed as having chosen none", () => {
    const older: Record<string, unknown> = { ...draft() };
    delete older.setupId;
    const restored = parseTradeDraft(JSON.stringify(older));

    assert.ok(restored, "a draft from an older bundle is somebody's unfinished trade");
    assert.equal(restored.setupId, "");
    assert.equal(restored.symbol, "NVDA", "and the rest of it is untouched");
  });

  it("still refuses a setupId that is not a string", () => {
    const raw = JSON.stringify({ ...draft(), setupId: 7 });
    assert.equal(parseTradeDraft(raw), null);
  });
});

describe("what it refuses to trust", () => {
  it("returns nothing when there is nothing", () => {
    assert.equal(takeTradeDraft(fakeStorage()), null);
    assert.equal(parseTradeDraft(null), null);
  });

  /* The store is writable by any script on the page, so this is untrusted input. */
  it("discards anything that is not a draft rather than repairing it", () => {
    for (const raw of [
      "not json",
      "null",
      "42",
      '"a string"',
      "[]",
      "{}",
      '{"accountId":"a"}',
      '{"accountId":"a","market":"stocks","symbol":"X","direction":"long","mode":"simple","stillOpen":false,"fills":[],"instrument":{}}',
      '{"accountId":"a","market":"stocks","symbol":"X","direction":"long","mode":"other","stillOpen":false,"fills":[],"instrument":{}}',
      '{"accountId":"a","market":"stocks","symbol":"X","direction":"long","mode":"simple","stillOpen":"no","fills":[],"instrument":{}}',
      '{"accountId":"a","market":"stocks","symbol":"X","direction":"long","mode":"simple","stillOpen":false,"fills":{},"instrument":{}}',
      '{"accountId":"a","market":"stocks","symbol":"X","direction":"long","mode":"simple","stillOpen":false,"fills":[],"instrument":null}',
    ]) {
      assert.equal(parseTradeDraft(raw), null, raw.slice(0, 40));
    }
  });

  it("still clears a rejected draft, so it cannot be retried forever", () => {
    const storage = fakeStorage({ "vertsai:trade-draft": "not json" });
    assert.equal(takeTradeDraft(storage), null);
    assert.equal(storage.map.size, 0);
  });

  it("survives a store that refuses to cooperate", () => {
    const hostile = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };

    // A browser with site data disabled must not break the navigation.
    assert.doesNotThrow(() => saveTradeDraft(draft(), hostile));
    assert.doesNotThrow(() => clearTradeDraft(hostile));
    assert.equal(readTradeDraftRaw(hostile), null);
    assert.equal(takeTradeDraft(hostile), null);
  });

  it("does nothing at all without a store, as on the server", () => {
    assert.equal(readTradeDraftRaw(null), null);
    assert.equal(takeTradeDraft(null), null);
    assert.doesNotThrow(() => saveTradeDraft(draft(), null));
    assert.doesNotThrow(() => clearTradeDraft(null));
  });
});


describe("retired trade prose is absent from draft recovery and serialization", () => {
  it("projects every supported simple and financial fill field without restoring notes or reflection", () => {
    for (const input of [draft(), { ...draft(), mode: "fills" as const, financialMode: "preserve-unavailable" as const, fees: "", instrument: { root: "ES", contractMonth: "2026-09", tickSize: "0.25", tickValue: "12.50" }, fills: [{ side: "buy" as const, quantity: "2", price: "5000", date: "2026-07-15", time: "09:35", fee: "" }] }]) {
      const old = { ...input, notes: "Old note", reflection: "Old reflection", journal: { notes: "Injected" } };
      const encoded = "financialMode" in input ? JSON.stringify({ version: 2, entry: old }) : JSON.stringify(old);
      assert.deepEqual(parseTradeDraft(encoded), input);
      const storage=fakeStorage();saveTradeDraft(old,storage);
      assert.deepEqual(takeTradeDraft(storage),input);
      const attempt="11111111-1111-4111-8111-111111111111";saveTradeSubmissionDraft(attempt,old,storage);
      assert.deepEqual(parseTradeDraft(readTradeSubmissionDraftRaw(attempt,storage)),input);
      assert.doesNotMatch(readTradeSubmissionDraftRaw(attempt,storage)!, /Old note|Old reflection|Injected|"notes"|"reflection"|"journal"/);
    }
  });
});
