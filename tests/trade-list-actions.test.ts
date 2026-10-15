import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as tradesNavigation from "../lib/trades-navigation.ts";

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
    "@/lib/trades-navigation": tradesNavigation,
    "@/lib/firestore/trades-view": { validateTradeOrigin: async (_uid: string, context: unknown) => context },
    "next/cache": { revalidatePath: (path: string) => calls.revalidated.push(path) },
    "next/navigation": {
      redirect: (path: string) => {
        calls.redirects.push(path);
        throw new Error(`redirect:${path}`);
      },
    },
    "@/lib/auth/session": { getSessionUser: async () => ({ uid: "owner" }) },
    "@/lib/billing/access": { paidAccessRefusal: async () => null },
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
      deleteTradesAction: (
        ids: string[],
      ) => Promise<{ deleted: string[]; failed: { id: string; message: string }[]; warnings?: string[] }>;
    },
    store,
    calls,
    failDeleteFor: (fn: (id: string) => Error | null) => void (deleteFailure = fn),
    failPurgeFor: (fn: (id: string) => Error | null) => void (purgeFailure = fn),
    causeConflict: () => void (conflictOnUpdate = true),
  };
}

describe("the retired product save-note endpoint", () => {
  it("exports no dedicated legacy prose writer and performs no writes or invalidations", () => {
    const h=harness();
    assert.equal(Object.hasOwn(h.actions,"updateTradeNoteAction"),false);
    assert.deepEqual(h.calls.updates,[]);assert.equal(h.calls.creates,0);
    assert.deepEqual(h.calls.deletes,[]);assert.deepEqual(h.calls.purges,[]);assert.deepEqual(h.calls.revalidated,[]);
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

  it("rejects a malformed selection without looking it up or partially deleting", async () => {
    const h = harness(three());
    const result = await h.actions.deleteTradesAction(["../../etc/passwd", "t1", "a/b"]);

    assert.deepEqual([...result.deleted], []);
    assert.equal(result.failed.length, 1);
    assert.equal(h.calls.deletes.length, 0);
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

  it("rejects more than 25 without silently truncating the selected rows", async () => {
    const many = Array.from({ length: 80 }, (_, i) => trade({ id: `t${i}` }));
    const h = harness(many);
    const result = await h.actions.deleteTradesAction(many.map((t) => t.id));

    assert.equal(result.deleted.length, 0);
    assert.equal(result.failed.length, 80);
    assert.equal(h.store.size, 80);
    assert.equal(h.calls.deletes.length, 0);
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
    assert.equal(result.warnings?.length, 1);
    assert.match(result.warnings![0], /Cleanup remains incomplete/);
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

// Closed Trades follow-on to F5-07.06. Frozen importer loaders remain unchanged.
// Load the real current origin validator/parser and real financial repository;
// only Next/auth, isolated Admin storage and unrelated action ports are substituted.
import { loadCurrentFinancialEditAction } from "./helpers/trades-financial-action.ts";
import { phase5RepositoryFixture, withFinancialWrites, ok } from "./helpers/import-phase-5.ts";
import { emptyTradeEntry, tradeToEntryInput } from "../lib/trading/trade-entry.ts";

it("Trades successor actual financial edit preserves every F5-07.06 assertion with real origin ownership and revision checks",async()=>withFinancialWrites(async()=>{
  const f=await phase5RepositoryFixture(),job=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));await f.h.jobs.resumeImportJob(f.uid,"account",job.jobId);
  const path=[...f.h.store.keys()].find(p=>/^users\/owner\/trades\/[^/]+$/.test(p))!;
  const saved=f.h.store.get(path)!;saved.journal={...saved.journal as object,notes:"Saved legacy note",reflection:"Saved legacy reflection",plannedEntry:"3.5",plannedStop:"3.1",plannedTarget:"4.8",executionGrade:"A",rulesFollowed:["Wait"],rulesBroken:["Chased"],tags:["momentum"],screenshots:["users/owner/legacy.png"],legacyCustom:{marker:"Kept exactly"}};
  const trade=await f.h.trades.getTrade(f.uid,path.split("/").at(-1)!);assert.ok(trade?.financial);
  const raw=tradeToEntryInput(trade,f.account.timezone,"USD"),ui=loadCurrentFinancialEditAction(f.h);
  function form(price?:string){
    const d=new FormData();for(const [key,value]of Object.entries(raw))if(typeof value==="string")d.set(key,value);
    d.set("revision",String(trade!.revision));d.set("reportedNetPnlMinor","999999");d.set("financial",JSON.stringify({...trade!.financial,effectiveNet:{state:"known",amountMinor:999999}}));d.set("uid","other");
    d.set("returnTo",`/app/trades?account=account&after=${trade!.id}`);d.set("detailTab","journal");
    for(const [index,fill]of raw.fills.entries())for(const key of ["side","quantity","price","date","time","fee"]as const)d.append("fill."+key,key==="price"&&index===1&&price?price:fill[key]);return d;
  }
  const before=structuredClone([...f.h.store]);
  const denied=await ui.actions.updateTradeAction(trade.id,{errors:{},message:null},form("4.20"));assert.match(denied.message??"",/Acknowledge/);assert.deepEqual([...f.h.store],before);assert.equal(ui.revalidated.length,0);
  const metadata=form();metadata.set("notes","Action note");metadata.set("reflection","Forged reflection");metadata.set("journal",JSON.stringify({notes:null,reflection:null}));
  await assert.rejects(async()=>{const result=await ui.actions.updateTradeAction(trade.id,{errors:{},message:null},metadata);throw Error("unexpected:"+JSON.stringify(result));},/redirect:.*tab=journal.*saved=1/);
  const after=await f.h.trades.getTrade(f.uid,trade.id);assert.ok(after?.financial);assert.equal(after.netPnlMinor,11450);assert.equal(after.feesTotalMinor,null);assert.deepEqual(after.financial,trade.financial);assert.deepEqual(after.executions,trade.executions);assert.deepEqual(after.journal,trade.journal);assert.equal(after.revision,trade.revision+1);assert.ok(ui.revalidated.includes("/app/trades"));assert.ok(ui.revalidated.includes("/app/accounts/account"));
  assert.ok(f.h.reads.filter(p=>p.startsWith("users/")).every(p=>p.startsWith("users/owner/")));
  const stale=await ui.actions.updateTradeAction(trade.id,{errors:{},message:null},form());assert.equal(stale.conflict,true);assert.deepEqual((await f.h.trades.getTrade(f.uid,trade.id))?.financial,after.financial);
  const foreign=tradesNavigation.parseTradesContext({account:"foreign",after:trade.id}).context;
  assert.equal(await ui.origin.validateTradeOrigin(f.uid,foreign),null);
  const missing=tradesNavigation.parseTradesContext({account:"account",after:"foreign-trade"}).context;
  assert.equal((await ui.origin.validateTradeOrigin(f.uid,missing))?.after,null);
  const writes=f.h.writes.length,reads=f.h.reads.length;ui.signOut();await assert.rejects(()=>ui.actions.updateTradeAction(trade.id,{errors:{},message:null},form()),/redirect:\/login/);assert.equal(f.h.reads.length,reads);assert.equal(f.h.writes.length,writes);
}));


it("actual Add Trade action ignores retired prose and persists the verified financial entry only",async()=>withFinancialWrites(async()=>{
  const f=await phase5RepositoryFixture(),ui=loadCurrentFinancialEditAction(f.h);
  const raw={...emptyTradeEntry("account","stocks","USD"),symbol:"NEW",entryDate:"2026-09-08",entryTime:"09:35",entryPrice:"10",quantity:"2",exitDate:"2026-09-08",exitTime:"10:35",exitPrice:"11",fees:"0.25"};
  const data=new FormData();for(const [key,value]of Object.entries(raw))if(typeof value==="string")data.set(key,value);
  data.set("createRequestId","11111111-1111-4111-8111-111111111111");data.set("notes","Injected note");data.set("reflection","Injected reflection");data.set("journal",JSON.stringify({notes:"Injected journal",plannedStop:"0"}));data.set("uid","foreign");data.set("netPnlMinor","999999");
  await assert.rejects(ui.actions.createTradeAction({errors:{},message:null},data),/redirect:.*saved=1/);
  const paths=[...f.h.store.keys()].filter(path=>/^users\/owner\/trades\/[^/]+$/.test(path));assert.equal(paths.length,1);
  const saved=await f.h.trades.getTrade(f.uid,paths[0].split("/").at(-1)!);assert.ok(saved);
  assert.equal(saved.symbol,"NEW");assert.equal(saved.accountId,"account");assert.equal(saved.source,"manual");assert.equal(saved.netPnlMinor,175);assert.equal(saved.executions.length,2);assert.equal(saved.executions[0].price,"10");assert.equal(saved.executions[1].price,"11");assert.equal(saved.journal.notes,null);assert.equal(saved.journal.reflection,null);assert.equal(saved.journal.plannedStop,null);
  assert.ok(f.h.reads.filter(path=>path.startsWith("users/")).every(path=>path.startsWith("users/owner/")));
}));

it("actual normal economic edit preserves every saved legacy journal value while ignoring removed form fields",async()=>withFinancialWrites(async()=>{
  const f=await phase5RepositoryFixture(),ui=loadCurrentFinancialEditAction(f.h);
  const raw={...emptyTradeEntry("account","stocks","USD"),symbol:"AUDIT",entryDate:"2026-09-08",entryTime:"09:35",entryPrice:"10",quantity:"2",exitDate:"2026-09-08",exitTime:"10:35",exitPrice:"11",fees:"0.25"};
  function form(input:typeof raw){const data=new FormData();for(const [key,value]of Object.entries(input))if(typeof value==="string")data.set(key,value);return data;}
  const create=form(raw);create.set("createRequestId","22222222-2222-4222-8222-222222222222");
  await assert.rejects(ui.actions.createTradeAction({errors:{},message:null},create),/redirect:/);
  const path=[...f.h.store.keys()].find(path=>/^users\/owner\/trades\/[^/]+$/.test(path));assert.ok(path);
  const stored=f.h.store.get(path)!;stored.journal={...stored.journal as object,notes:"OLD NOTES",reflection:"OLD REFLECTION",plannedEntry:"10",plannedStop:"9",plannedTarget:"12",executionGrade:"A",tags:["historic"],rulesFollowed:["kept"],rulesBroken:["old"],screenshots:["historical-key"],legacyCustom:{value:["nested",1]}};
  const before=await f.h.trades.getTrade(f.uid,path.split("/").at(-1)!);assert.ok(before&&!before.financial);assert.equal(before.netPnlMinor,175);
  const edit=form({...tradeToEntryInput(before,f.account.timezone,"USD"),exitPrice:"11.50"});edit.set("revision",String(before.revision));edit.set("notes","FORGED");edit.set("reflection","FORGED");edit.set("journal","{}");
  await assert.rejects(ui.actions.updateTradeAction(before.id,{errors:{},message:null},edit),/redirect:/);
  const after=await f.h.trades.getTrade(f.uid,before.id);assert.ok(after);assert.deepEqual(after.journal,before.journal);assert.equal(after.netPnlMinor,275);assert.equal(after.revision,before.revision+1);assert.equal(after.source,before.source);assert.equal(after.importId,before.importId);assert.deepEqual(after.grouping,before.grouping);
}));
