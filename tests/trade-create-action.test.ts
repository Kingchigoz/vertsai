import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const firstRequest = "11111111-1111-4111-8111-111111111111";
const nextRequest = "22222222-2222-4222-8222-222222222222";

/** Runs the real Server Action with only its session, repository and Next boundaries replaced. */
function harness() {
  const calls = {
    rawEntries: [] as Record<string,unknown>[],
    accounts: [] as [string, string][],
    creates: [] as [string, unknown, string][],
    prior: [] as [string, string][],
    revalidated: [] as string[],
    redirects: [] as string[],
  };
  let priorTrade: { id: string; accountId: string } | null = null;
  let createFailure: Error | null = null;
  let generated = 0;

  class MalformedTradeError extends Error {}
  class TradeConflictError extends Error {}
  class TradeSetupError extends Error {}

  const account = { id: "account-1", name: "Cash" };
  const modules: Record<string, unknown> = {
    "next/cache": {
      revalidatePath: (path: string) => calls.revalidated.push(path),
    },
    "next/navigation": {
      redirect: (path: string) => {
        calls.redirects.push(path);
        throw new Error(`redirect:${path}`);
      },
    },
    "@/lib/billing/access": { paidAccessRefusal: async () => null },
    "@/lib/auth/session": {
      getSessionUser: async () => ({ uid: "owner" }),
    },
    "@/lib/firestore/accounts": {
      getAccount: async (uid: string, accountId: string) => {
        calls.accounts.push([uid, accountId]);
        return account;
      },
    },
    "@/lib/firestore/trades": {
      MalformedTradeError,
      TradeConflictError,
      TradeSetupError,
      getTradeForCreateRequest: async (uid: string, requestId: string) => {
        calls.prior.push([uid, requestId]);
        return priorTrade;
      },
      createTrade: async (uid: string, input: unknown, requestId: string) => {
        calls.creates.push([uid, input, requestId]);
        if (createFailure) throw createFailure;
        generated += 1;
        return `manual-${requestId}-${generated}`;
      },
      deleteTrade: async () => {},
      getTrade: async () => null,
      updateTrade: async () => {},
    },
    "@/lib/firestore/screenshots": {
      ScreenshotStorageError: class extends Error {},
      abandonScreenshotUpload: async () => {},
      deleteScreenshot: async () => {},
      finalizeScreenshotUpload: async () => ({ ok: true }),
      purgeTradeScreenshots: async () => ({ orphanedPrefix: null }),
      reserveScreenshotUpload: async () => ({ ok: false, refusal: "unavailable" }),
      signScreenshot: async () => null,
    },
    "@/lib/trading/screenshots": { describeRefusal: () => "Unavailable." },
    "@/lib/trading/accounts": {
      CAPITAL_KIND_LABELS: {},
      accountDisplayName: () => "Cash",
    },
    "@/lib/trading/trade-entry": {
      INSTRUMENT_FIELDS: { stocks: [] },
      buildTradeEntry: (raw: Record<string,unknown>) => {
        calls.rawEntries.push(raw);
        return {ok:true,input:{accountId:raw.accountId},notices:[]};
      },
    },
    "@/lib/trading/markets": { isMarket: (value: unknown) => value === "stocks" },
    "@/lib/trading/trade-request": {
      isTradeCreateRequestId: (value: unknown) =>
        typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value),
    },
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

  const source = readFileSync(
    new URL("../app/app/trades/actions.ts", import.meta.url),
    "utf8",
  );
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
    console,
  });

  const form = (requestId: string, accountId = "account-1") => {
    const data = new FormData();
    data.set("createRequestId", requestId);
    data.set("accountId", accountId);
    data.set("market", "stocks");
    data.set("mode", "simple");
    return data;
  };

  return {
    action: exports.createTradeAction as (
      previous: { errors: Record<string, string>; message: string | null },
      formData: FormData,
    ) => Promise<{
      errors: Record<string, string>;
      message: string | null;
    }>,
    calls,
    form,
    failCreate: (error: Error) => {
      createFailure = error;
    },
    setPrior: (trade: { id: string; accountId: string }) => {
      priorTrade = trade;
    },
  };
}

const previous = { errors: {}, message: null };

describe("Add Trade Server Action", () => {
  it("creates first and subsequent Trades for the verified owner and returns each detail page", async () => {
    const h = harness();
    await assert.rejects(h.action(previous, h.form(firstRequest)), {
      message: `redirect:/app/trades/manual-${firstRequest}-1?saved=1&attempt=${firstRequest}`,
    });
    await assert.rejects(h.action(previous, h.form(nextRequest)), {
      message: `redirect:/app/trades/manual-${nextRequest}-2?saved=1&attempt=${nextRequest}`,
    });

    assert.deepEqual(h.calls.redirects, [
      `/app/trades/manual-${firstRequest}-1?saved=1&attempt=${firstRequest}`,
      `/app/trades/manual-${nextRequest}-2?saved=1&attempt=${nextRequest}`,
    ]);
    assert.deepEqual(h.calls.accounts, [["owner", "account-1"], ["owner", "account-1"]]);
    assert.deepEqual(
      h.calls.creates.map(([uid, input, requestId]) => [uid, input, requestId]),
      [
        ["owner", { accountId: "account-1" }, firstRequest],
        ["owner", { accountId: "account-1" }, nextRequest],
      ],
    );
    assert.deepEqual(h.calls.revalidated, [
      "/app/trades",
      "/app/accounts/account-1",
      "/app/trades",
      "/app/accounts/account-1",
    ]);
  });

  it("finishes navigation for an already-committed retry without another create", async () => {
    const h = harness();
    h.setPrior({ id: `manual-${firstRequest}`, accountId: "account-1" });

    await assert.rejects(h.action(previous, h.form(firstRequest)), {
      message: `redirect:/app/trades/manual-${firstRequest}?saved=1&attempt=${firstRequest}`,
    });
    assert.equal(h.calls.creates.length, 0);
    assert.equal(h.calls.accounts.length, 0);
  });

  it("returns a clear failure and does not claim a destination", async () => {
    const h = harness();
    h.failCreate(new Error("Firestore was unavailable. Nothing was saved."));

    const result = await h.action(previous, h.form(firstRequest));

    assert.equal(
      result.message,
      "The trade could not be saved. Your entries are still here; try again.",
    );
    assert.equal(h.calls.redirects.length, 0);
    assert.equal(h.calls.creates.length, 1);
  });

  it("rejects a malformed attempt before Account resolution or persistence", async () => {
    const h = harness();
    const result = await h.action(previous, h.form("not-a-request"));

    assert.match(result.message ?? "", /save attempt.*no longer valid/i);
    assert.equal(h.calls.prior.length, 0);
    assert.equal(h.calls.accounts.length, 0);
    assert.equal(h.calls.creates.length, 0);
  });
});


it("create parser drops forged retired prose before invoking the entry builder",async()=>{
  const h=harness(),data=h.form(firstRequest);
  data.set("notes","Forged note");data.set("reflection","Forged reflection");data.set("journal",JSON.stringify({notes:"Forged embedded journal"}));
  await assert.rejects(h.action(previous,data),{message:`redirect:/app/trades/manual-${firstRequest}-1?saved=1&attempt=${firstRequest}`});
  assert.equal(h.calls.rawEntries.length,1);
  const raw=h.calls.rawEntries[0];for(const key of ["notes","reflection","journal"])assert.equal(Object.hasOwn(raw,key),false);
  assert.equal(raw.accountId,"account-1");assert.equal(raw.market,"stocks");assert.equal(raw.mode,"simple");
  assert.deepEqual(h.calls.accounts,[["owner","account-1"]]);assert.equal(h.calls.creates.length,1);assert.deepEqual(h.calls.revalidated,["/app/trades","/app/accounts/account-1"]);
});
