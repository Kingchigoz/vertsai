/**
 * COACH-CAP-001: the trial's 20 Coach replies and the atomic daily limit (DAILY_REPLY_LIMIT).
 *
 * The pipeline (lib/coach-reply) runs over the real conversation repository, and the trial cap
 * (lib/billing/access) and the daily limit (lib/firestore/coach-conversations) run as written,
 * over an in-memory Firestore whose transactions are optimistic like the real one: a transaction
 * whose reads changed before it committed runs again. No credentials, no database, no model.
 */
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as entitlement from "../lib/billing/entitlement.ts";
import * as exempt from "../lib/billing/exempt.ts";
import { coachById, type CoachProfile } from "../lib/coach.ts";
import * as cap from "../lib/coach-cap.ts";
import { COACH_CAP_COPY, COACH_TRIAL_CAP, dailyLimitTitle, trialRepliesLeftLabel } from "../lib/coach-cap-copy.ts";
import { problemFor } from "../lib/coach-errors.ts";
import * as model from "../lib/coach-model.ts";
import { runCoachReply, type ReplyDeps } from "../lib/coach-reply.ts";
import * as room from "../lib/coach-room.ts";

type Data = Record<string, unknown>;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/* ───────────────────────────────────────────── an optimistic in-memory Firestore ───── */

function firestore() {
  const store = new Map<string, Data>();
  const versions = new Map<string, number>();
  const reads: string[] = [];
  let auto = 0;
  const write = (path: string, data: Data) => {
    store.set(path, structuredClone(data));
    versions.set(path, (versions.get(path) ?? 0) + 1);
  };
  const snapshot = (path: string) => {
    const data = store.get(path);
    return { id: path.split("/").at(-1)!, exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined), get: (f: string) => data?.[f] };
  };
  function doc(path: string) {
    return {
      path,
      id: path.split("/").at(-1)!,
      collection: (name: string) => collection(`${path}/${name}`),
      get: async () => (reads.push(path), snapshot(path)),
      set: async (data: Data, options?: { merge?: boolean }) => write(path, options?.merge ? { ...store.get(path), ...data } : data),
      update: async (data: Data) => write(path, { ...store.get(path), ...data }),
    };
  }
  function collection(path: string) {
    const query = { orderBy: () => query, limit: () => query, select: () => query, where: () => query, get: async () => ({ docs: [] }) };
    return { ...query, doc: (id?: string) => doc(`${path}/${id ?? `auto${++auto}`}`) };
  }
  const db = {
    collection,
    runTransaction: async <T,>(fn: (t: unknown) => Promise<T>) => {
      for (let run = 0; run < 10; run += 1) {
        const seen = new Map<string, number>();
        const writes: (() => void)[] = [];
        const transaction = {
          get: async (target: { path: string }) => {
            seen.set(target.path, versions.get(target.path) ?? 0);
            reads.push(target.path);
            return snapshot(target.path);
          },
          set: (ref: { path: string }, data: Data, options?: { merge?: boolean }) => writes.push(() => write(ref.path, options?.merge ? { ...store.get(ref.path), ...data } : data)),
          update: (ref: { path: string }, data: Data) => writes.push(() => write(ref.path, { ...store.get(ref.path), ...data })),
        };
        const result = await fn(transaction);
        /* Let a concurrent request read the same documents before this one commits. */
        await new Promise((resolve) => setImmediate(resolve));
        if ([...seen].some(([path, version]) => (versions.get(path) ?? 0) !== version)) continue;
        for (const apply of writes) apply();
        return result;
      }
      throw new Error("transaction contention");
    },
  };
  return { db, store, reads };
}

function load(path: string, modules: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const { outputText } = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name} in ${path}`);
      return modules[name];
    },
    Date,
    Error,
    Math,
    Number,
    Boolean,
    String,
    Promise,
    console,
    process,
  });
  return exports;
}

/* ───────────────────────────────────────────── billing world (lib/billing/access) ───── */

const FLOOR = Date.UTC(2026, 9, 20);
const NOW_CREATED = new Date(Date.now() - 60_000).toUTCString();

interface Person {
  email?: string;
  emailVerified?: boolean;
  created?: string;
}

function billingWorld(options: { enabled?: boolean } = {}) {
  const fs = firestore();
  const people = new Map<string, Person>();
  const authLookups: string[] = [];
  const auth = {
    getUser: async (uid: string) => {
      authLookups.push(uid);
      const p = people.get(uid);
      if (!p) throw new Error("no such user");
      return { uid, email: p.email, emailVerified: p.emailVerified ?? false, metadata: { creationTime: p.created ?? NOW_CREATED } };
    },
  };
  const admin = { getAdminDb: () => fs.db };
  const billing = load("lib/firestore/billing.ts", { "server-only": {}, "@/lib/firestore/admin": admin, "@/lib/billing/entitlement": entitlement });
  const access = load("lib/billing/access.ts", {
    "server-only": {},
    "node:crypto": crypto,
    react: { cache: (fn: unknown) => fn },
    "@/lib/auth/admin": { getAdminAuth: () => auth },
    "@/lib/billing/entitlement": entitlement,
    "@/lib/firestore/admin": admin,
    "@/lib/firestore/billing": billing,
    "@/lib/billing/enabled": { billingEnabled: () => options.enabled ?? true, trialFloorMs: () => FLOOR },
    "@/lib/billing/exempt": exempt,
    "@/lib/coach-cap": cap,
  }) as unknown as typeof import("../lib/billing/access.ts");
  return { ...fs, people, authLookups, access };
}

const countAt = (w: ReturnType<typeof billingWorld>, key: string) => w.store.get(`${cap.COACH_TRIAL_COLLECTION}/${key}`)?.replies;

async function reserveN(w: ReturnType<typeof billingWorld>, uid: string, n: number) {
  for (let i = 0; i < n; i += 1) assert.equal((await w.access.reserveCoachTrialReply(uid)).kind, "reserved");
}

/* ───────────────────────────────────────────── the pipeline over the repository ───── */

function conversations() {
  const fs = firestore();
  const repo = load("lib/firestore/coach-conversations.ts", {
    "server-only": {},
    "node:crypto": { randomUUID: () => crypto.randomUUID() },
    "@/lib/firestore/admin": { getAdminDb: () => fs.db },
    "@/lib/coach-room": room,
    "@/lib/coach-model": model,
  }) as unknown as typeof import("../lib/firestore/coach-conversations.ts");
  return { ...fs, repo };
}

const profile: CoachProfile = {
  coachId: "male",
  preferredName: "Test Trader",
  experience: "few-years",
  goal: "profitable",
  focus: ["discipline"],
  style: "direct",
  rhythm: "on-request",
  note: null,
  completedAt: "2026-10-01T00:00:00.000Z",
  updatedAt: null,
};

const OK = { candidates: [{ content: { parts: [{ text: "What made you take it?" }] }, finishReason: "STOP" }] };

function seed(c: ReturnType<typeof conversations>, id = "c1") {
  const message = { id: `m-${id}`, role: "trader", origin: "trader", text: "I took the trade early.", at: "2026-10-05T00:00:00.000Z" };
  c.store.set(`users/owner/coachConversations/${id}`, {
    version: 1, coachId: "male", subject: { kind: "open" }, title: "Conversation", facts: null, factsAt: null,
    messages: [message], messageCount: 1, preview: "", replyAttempt: null,
    createdAt: "2026-10-05T00:00:00.000Z", updatedAt: "2026-10-05T00:00:00.000Z",
  });
}

const MT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", year: "numeric", month: "2-digit", day: "2-digit" });
const today = () => `mt-${MT.format(new Date())}`;
const dailyCount = (c: ReturnType<typeof conversations>) => (c.store.get(`users/owner/coachUsage/${today()}`)?.replies as number | undefined) ?? 0;

/** A trial allowance stand-in that counts like the real one. */
function fakeTrial(used: number, mode: "capped" | "bypass" = "capped") {
  const state = { used, releases: 0, calls: 0 };
  const trialCap = async (): Promise<cap.TrialReservation> => {
    state.calls += 1;
    if (mode === "bypass") return { kind: "bypass" };
    const decision = cap.reserveUnit(state.used);
    if (!decision.ok) return { kind: "limit" };
    state.used = decision.next;
    return { kind: "reserved", left: decision.left, release: async () => { state.releases += 1; state.used = cap.releaseUnit(state.used); } };
  };
  return { state, trialCap };
}

function pipeline(c: ReturnType<typeof conversations>, options: { respond?: () => Promise<unknown>; trialCap?: ReplyDeps["trialCap"]; dailyLimit?: number } = {}) {
  const dispatches: number[] = [];
  const reserves: string[] = [];
  const deps: ReplyDeps = {
    enabled: () => true,
    coachFor: (conversation) => coachById(conversation.coachId)!,
    getConversation: c.repo.getConversation,
    activeCommitments: async () => [],
    repliesToday: c.repo.repliesToday,
    dailyLimit: options.dailyLimit ?? 1000,
    countReply: async () => assert.fail("with reserveDaily the reply is counted when it is reserved"),
    reserveDaily: c.repo.reserveDailyReply,
    releaseDaily: c.repo.releaseDailyReply,
    trialCap: options.trialCap,
    verifyAppCheck: async () => true,
    reserve: (...args) => (reserves.push(args[1]), c.repo.reserveReply(...args)),
    complete: c.repo.completeReply,
    settle: c.repo.settleReplyAttempt,
    dispatch: async () => (dispatches.push(1), (options.respond ?? (async () => OK))()),
    log: () => {},
  };
  const ask = (conversationId = "c1") => runCoachReply(deps, { uid: "owner", profile, conversationId, appCheckToken: "good-token", retryOf: null });
  return { deps, dispatches, reserves, ask };
}

/* ─────────────────────────────────────────────────────────────────────── tests ───── */

describe("COACH-CAP-001 pipeline: the trial cap", () => {
  it("under the cap: the reply is stored, one trial reply and one daily reply are counted", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(5);
    const p = pipeline(c, { trialCap: trial.trialCap });
    const outcome = await p.ask();
    assert.equal(outcome.problem, null);
    assert.equal(outcome.dispatched, 1);
    assert.equal(trial.state.used, 6);
    assert.equal(trial.state.releases, 0);
    assert.equal(outcome.trialRepliesLeft, COACH_TRIAL_CAP - 6);
    assert.equal(dailyCount(c), 1);
  });

  it("the 21st reply is refused as trial-limit before the daily limit, any reservation or the model", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(COACH_TRIAL_CAP);
    const p = pipeline(c, { trialCap: trial.trialCap });
    const outcome = await p.ask();
    assert.equal(outcome.category, "trial-limit");
    assert.equal(outcome.problem, "trial-limit");
    assert.equal(outcome.dispatched, 0);
    assert.equal(outcome.trialRepliesLeft, 0);
    assert.equal(p.dispatches.length, 0);
    assert.deepEqual(p.reserves, [], "no conversation reservation");
    assert.equal(dailyCount(c), 0, "no daily reply is taken");
  });

  it("the model throws: the trial reply and the daily reply are given back, counts unchanged", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(7);
    const p = pipeline(c, { trialCap: trial.trialCap, respond: async () => { throw Object.assign(new Error("down"), { code: "fetch-error", customErrorData: { status: 503 } }); } });
    const outcome = await p.ask();
    assert.equal(outcome.dispatched, 1);
    assert.equal(outcome.problem, "failed");
    assert.equal(trial.state.used, 7);
    assert.equal(trial.state.releases, 1);
    assert.equal(outcome.trialRepliesLeft, COACH_TRIAL_CAP - 7);
    assert.equal(dailyCount(c), 0);
  });

  it("a timeout (unknown outcome, recorded unresolved) gives both back", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(3);
    const p = pipeline(c, { trialCap: trial.trialCap, respond: async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); } });
    const outcome = await p.ask();
    assert.equal(outcome.category, "ambiguous");
    assert.equal(c.store.get("users/owner/coachConversations/c1")?.replyAttempt && (c.store.get("users/owner/coachConversations/c1")!.replyAttempt as Data).status, "unresolved");
    assert.equal(trial.state.used, 3);
    assert.equal(dailyCount(c), 0);
  });

  it("an unreadable response, and a refused conversation reservation, give both back", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(3);
    const p = pipeline(c, { trialCap: trial.trialCap, respond: async () => ({ candidates: [] }) });
    await p.ask();
    assert.equal(trial.state.used, 3);
    assert.equal(dailyCount(c), 0);

    /* Another request holds the reply: the conversation reservation refuses (in-progress). */
    const busy = conversations();
    seed(busy);
    const trial2 = fakeTrial(3);
    const p2 = pipeline(busy, { trialCap: trial2.trialCap });
    p2.deps.reserve = async () => ({ kind: "in-progress", conversation: (await busy.repo.getConversation("owner", "c1"))! });
    const outcome = await p2.ask();
    assert.equal(outcome.category, "in-progress");
    assert.equal(p2.dispatches.length, 0);
    assert.equal(trial2.state.used, 3);
    assert.equal(dailyCount(busy), 0);
  });

  it("a trial allowance that throws takes no daily reply and calls nothing", async () => {
    const c = conversations();
    seed(c);
    const p = pipeline(c, { trialCap: async () => { throw new Error("billing unavailable"); } });
    await assert.rejects(p.ask(), /billing unavailable/);
    assert.equal(p.dispatches.length, 0);
    assert.equal(dailyCount(c), 0);
  });

  it("bypass (paid, exempt, billing off) replies with no trial count and no counter", async () => {
    const c = conversations();
    seed(c);
    const trial = fakeTrial(COACH_TRIAL_CAP, "bypass");
    const outcome = await pipeline(c, { trialCap: trial.trialCap }).ask();
    assert.equal(outcome.problem, null);
    assert.equal(outcome.dispatched, 1);
    assert.equal(outcome.trialRepliesLeft, undefined);
    assert.equal(dailyCount(c), 1, "the daily limit still counts for everyone");
  });
});

describe("COACH-CAP-001 pipeline: the daily limit (DAILY_REPLY_LIMIT, injected), atomic, for everyone", () => {
  /* Injected, as conversation-actions injects DAILY_REPLY_LIMIT: the number itself is never pinned here. */
  const LIMIT = 7;
  it("at the limit: refused before the reservation or the model; a capped trial's reply goes back; the trader's message stays stored", async () => {
    const c = conversations();
    seed(c);
    c.store.set(`users/owner/coachUsage/${today()}`, { replies: LIMIT });
    const trial = fakeTrial(4);
    const p = pipeline(c, { trialCap: trial.trialCap, dailyLimit: LIMIT });
    const outcome = await p.ask();
    assert.equal(outcome.category, "limit");
    assert.equal(outcome.problem, "limit");
    assert.equal(trial.state.used, 4, "the trial reply is given back");
    assert.equal(outcome.trialRepliesLeft, COACH_TRIAL_CAP - 4);
    assert.deepEqual(p.reserves, []);
    assert.equal(p.dispatches.length, 0);
    assert.equal(dailyCount(c), LIMIT);
    /* "What you wrote is saved": the unanswered message is in the stored conversation after the refusal. */
    const stored = await c.repo.getConversation("owner", "c1");
    assert.equal(stored!.messages.at(-1)!.text, "I took the trade early.");
    assert.equal(room.awaitingReply(stored!.messages), true);
  });

  it("trial used up AND daily limit reached: the trial refusal wins", async () => {
    const c = conversations();
    seed(c);
    c.store.set(`users/owner/coachUsage/${today()}`, { replies: LIMIT });
    const outcome = await pipeline(c, { trialCap: fakeTrial(COACH_TRIAL_CAP).trialCap, dailyLimit: LIMIT }).ask();
    assert.equal(outcome.category, "trial-limit");
    assert.equal(outcome.problem, "trial-limit");
    assert.equal(dailyCount(c), LIMIT);
  });

  it("the trader's message is stored before the reply is attempted (sendMessageAction)", () => {
    const actions = read("app/app/ai-coach/conversation-actions.ts");
    const send = actions.slice(actions.indexOf("export async function sendMessageAction"));
    assert.ok(send.indexOf("await appendMessages(") > 0 && send.indexOf("await appendMessages(") < send.indexOf("await reply("));
  });

  it("two sends at one below the limit, at the same moment: exactly one is reserved", async () => {
    const c = conversations();
    c.store.set(`users/owner/coachUsage/${today()}`, { replies: LIMIT - 1 });
    const results = await Promise.all([c.repo.reserveDailyReply("owner", LIMIT), c.repo.reserveDailyReply("owner", LIMIT)]);
    assert.equal(results.filter((r) => r !== null).length, 1);
    assert.equal(dailyCount(c), LIMIT);
  });

  it("two pipeline sends at one below the limit: one reply, one refused as limit, one model call", async () => {
    const c = conversations();
    seed(c, "c1");
    seed(c, "c2");
    c.store.set(`users/owner/coachUsage/${today()}`, { replies: LIMIT - 1 });
    const p = pipeline(c, { dailyLimit: LIMIT });
    const outcomes = await Promise.all([p.ask("c1"), p.ask("c2")]);
    assert.deepEqual(outcomes.map((o) => o.category).sort((a, b) => String(a).localeCompare(String(b))), ["limit", null].sort((a, b) => String(a).localeCompare(String(b))));
    assert.equal(p.dispatches.length, 1);
    assert.equal(dailyCount(c), LIMIT);
  });

  it("the model fails: the daily reply is refunded", async () => {
    const c = conversations();
    seed(c);
    c.store.set(`users/owner/coachUsage/${today()}`, { replies: 10 });
    await pipeline(c, { respond: async () => { throw Object.assign(new Error("x"), { code: "fetch-error", customErrorData: { status: 500 } }); } }).ask();
    assert.equal(dailyCount(c), 10);
  });

  it("release never goes below zero", async () => {
    const c = conversations();
    await c.repo.releaseDailyReply("owner", today());
    assert.equal(dailyCount(c), 0);
  });
});

describe("COACH-CAP-001 trial cap (lib/billing/access)", () => {
  const verified = (email: string): Person => ({ email, emailVerified: true });

  it("a new verified trial is marked, capped at 20, and the 21st is refused", async () => {
    const w = billingWorld();
    w.people.set("u1", verified("placeholderuser@gmail.com"));
    await w.access.getBillingState("u1");
    const key = w.access.trialLedgerKey("placeholderuser@gmail.com");
    assert.equal(w.store.get(`trialLedger/${key}`)?.coachCap, cap.COACH_CAP_MARKER, "new ledger entries carry the marker");
    assert.equal(await w.access.coachTrialRepliesLeft("u1"), 20);
    await reserveN(w, "u1", 20);
    assert.equal((await w.access.reserveCoachTrialReply("u1")).kind, "limit");
    assert.equal(countAt(w, key), 20);
    assert.equal(await w.access.coachTrialRepliesLeft("u1"), 0);
  });

  it("the count is keyed by the trial ledger's own key: a recreated account (same address, +tag, dots) keeps it", async () => {
    const w = billingWorld();
    w.people.set("old", verified("placeholder.user@gmail.com"));
    await w.access.getBillingState("old");
    await reserveN(w, "old", 12);
    w.people.delete("old");
    w.people.set("new", verified("placeholderuser+again@googlemail.com"));
    await w.access.getBillingState("new");
    assert.equal(await w.access.coachTrialRepliesLeft("new"), 8);
    assert.ok(w.store.has(`${cap.COACH_TRIAL_COLLECTION}/${w.access.trialLedgerKey("placeholderuser@gmail.com")}`));
    assert.match(read("lib/billing/access.ts"), /function ledgerDoc\(email: string\) \{\n\s*return getAdminDb\(\)\.collection\("trialLedger"\)\.doc\(trialLedgerKey\(email\)\);/u, "one key function for both");
  });

  it("an unverified address counts against the trader's uid, marked on the billing record", async () => {
    const w = billingWorld();
    w.people.set("u2", { email: "placeholderuser@example.com", emailVerified: false });
    await w.access.getBillingState("u2");
    assert.equal(w.store.get("users/u2/billing/current")?.coachCap, cap.COACH_CAP_MARKER);
    assert.equal([...w.store.keys()].some((k) => k.startsWith("trialLedger/")), false, "no ledger entry for an unverified address");
    await reserveN(w, "u2", 2);
    assert.equal(countAt(w, "uid-u2"), 2);
    assert.equal(cap.trialCapKey(null, "u2"), "uid-u2");
  });

  it("unverified then verified: the trial keeps its uid count, the next send is refused as trial-limit with no model call, the counter shows 0 (Kai review)", async () => {
    const w = billingWorld();
    w.people.set("u9", { email: "placeholderuser@gmail.com", emailVerified: false });
    await w.access.getBillingState("u9");
    await reserveN(w, "u9", 20);
    w.people.set("u9", { email: "placeholderuser@gmail.com", emailVerified: true });
    await w.access.getBillingState("u9");
    assert.equal([...w.store.keys()].some((k) => k.startsWith("trialLedger/")), false, "verifying writes no ledger entry");
    assert.equal(await w.access.coachTrialRepliesLeft("u9"), 0);
    assert.equal((await w.access.reserveCoachTrialReply("u9")).kind, "limit");

    const c = conversations();
    seed(c);
    const p = pipeline(c, { trialCap: () => w.access.reserveCoachTrialReply("u9") });
    const outcome = await p.ask();
    assert.equal(outcome.category, "trial-limit");
    assert.equal(outcome.dispatched, 0);
    assert.equal(p.dispatches.length, 0);
    assert.equal(countAt(w, "uid-u9"), 20);
  });

  it("unverified then verified with an older unmarked ledger entry for the same address: still counted under uid, still refused (Kai review)", async () => {
    const w = billingWorld();
    const key = w.access.trialLedgerKey("placeholderuser@gmail.com");
    w.store.set(`trialLedger/${key}`, { trialStartedAtMs: FLOOR, createdAtMs: FLOOR - 1 });
    w.people.set("u10", { email: "placeholderuser@gmail.com", emailVerified: false });
    await w.access.getBillingState("u10");
    assert.equal(w.store.get("users/u10/billing/current")?.coachCap, cap.COACH_CAP_MARKER);
    await reserveN(w, "u10", 20);
    w.people.set("u10", { email: "placeholderuser@gmail.com", emailVerified: true });
    await w.access.getBillingState("u10");
    assert.equal(w.store.get(`trialLedger/${key}`)?.coachCap, undefined, "the older entry is never re-marked");
    assert.equal(await w.access.coachTrialRepliesLeft("u10"), 0);
    assert.equal((await w.access.reserveCoachTrialReply("u10")).kind, "limit");
    assert.equal(countAt(w, "uid-u10"), 20);
  });

  it("a trial whose ledger entry existed before this release is not capped, even with its start moved to the floor", async () => {
    const w = billingWorld();
    w.people.set("u3", verified("placeholderuser@gmail.com"));
    const key = w.access.trialLedgerKey("placeholderuser@gmail.com");
    w.store.set(`trialLedger/${key}`, { trialStartedAtMs: FLOOR, createdAtMs: FLOOR - 1 });
    await w.access.getBillingState("u3");
    assert.equal(w.store.get(`trialLedger/${key}`)?.coachCap, undefined, "an existing entry is never re-marked");
    assert.equal(w.store.get("users/u3/billing/current")?.coachCap, undefined, "a verified start never marks the billing record");
    assert.equal((await w.access.reserveCoachTrialReply("u3")).kind, "bypass");
    assert.equal(await w.access.coachTrialRepliesLeft("u3"), null, "no counter");
    assert.equal(w.store.has(`${cap.COACH_TRIAL_COLLECTION}/${key}`), false);
  });

  it("two sends at 19 of 20, at the same moment: exactly one is reserved", async () => {
    const w = billingWorld();
    w.people.set("u4", verified("placeholderuser@gmail.com"));
    await w.access.getBillingState("u4");
    await reserveN(w, "u4", 19);
    const both = await Promise.all([w.access.reserveCoachTrialReply("u4"), w.access.reserveCoachTrialReply("u4")]);
    assert.deepEqual(both.map((r) => r.kind).sort(), ["limit", "reserved"]);
    assert.equal(countAt(w, w.access.trialLedgerKey("placeholderuser@gmail.com")), 20);
  });

  it("release gives the unit back atomically", async () => {
    const w = billingWorld();
    w.people.set("u5", verified("placeholderuser@gmail.com"));
    await w.access.getBillingState("u5");
    const r = await w.access.reserveCoachTrialReply("u5");
    assert.equal(r.kind, "reserved");
    if (r.kind === "reserved") await r.release();
    assert.equal(await w.access.coachTrialRepliesLeft("u5"), 20);
  });

  it("billing off: bypass with no read at all, and no counter", async () => {
    const w = billingWorld({ enabled: false });
    w.people.set("u6", verified("placeholderuser@gmail.com"));
    assert.equal((await w.access.reserveCoachTrialReply("u6")).kind, "bypass");
    assert.equal(await w.access.coachTrialRepliesLeft("u6"), null);
    assert.deepEqual(w.reads, []);
    assert.deepEqual(w.authLookups, []);
  });

  it("exempt: bypass and no counter", async () => {
    const w = billingWorld();
    w.people.set("u7", verified("placeholderexempt@example.com"));
    process.env.BILLING_EXEMPT_EMAILS = "placeholderexempt@example.com";
    try {
      assert.equal((await w.access.reserveCoachTrialReply("u7")).kind, "bypass");
      assert.equal(await w.access.coachTrialRepliesLeft("u7"), null);
    } finally {
      delete process.env.BILLING_EXEMPT_EMAILS;
    }
  });

  it("paid (an active subscription): bypass and no counter, even with a marked trial at 20", async () => {
    const w = billingWorld();
    w.people.set("u8", verified("placeholderuser@gmail.com"));
    await w.access.getBillingState("u8");
    await reserveN(w, "u8", 20);
    w.store.set("users/u8/billing/current", { ...w.store.get("users/u8/billing/current"), subscriptionId: "sub_placeholder", status: "active", currentPeriodEndMs: Date.now() + 1e9 });
    assert.equal((await w.access.reserveCoachTrialReply("u8")).kind, "bypass");
    assert.equal(await w.access.coachTrialRepliesLeft("u8"), null);
  });
});

describe("COACH-CAP-001 daily limit day: midnight America/Edmonton", () => {
  const { repo } = conversations();
  const key = (iso: string) => repo.usageDay(new Date(iso));

  it("uses one zone constant and never a fixed offset", () => {
    assert.equal(repo.USAGE_TIME_ZONE, "America/Edmonton");
    const source = read("lib/firestore/coach-conversations.ts");
    assert.doesNotMatch(source.slice(source.indexOf("USAGE_TIME_ZONE")), /-0?6|UTC-6|\* 60 \* 60 \* 1000/u);
  });

  it("just before and just after midnight MT (MDT, UTC-6)", () => {
    assert.equal(key("2026-10-17T05:59:59.999Z"), "mt-2026-10-16");
    assert.equal(key("2026-10-17T06:00:00.000Z"), "mt-2026-10-17");
    assert.equal(key("2026-10-17T00:30:00.000Z"), "mt-2026-10-16", "6:30 PM MT is still the same Mountain day though UTC has rolled over");
  });

  it("DST ends Nov 1 2026: the 25-hour day keeps one key through the repeated 1 AM hour", () => {
    assert.equal(key("2026-11-01T06:00:00Z"), "mt-2026-11-01"); /* 00:00 MDT */
    assert.equal(key("2026-11-01T07:30:00Z"), "mt-2026-11-01"); /* 1:30 MDT */
    assert.equal(key("2026-11-01T08:30:00Z"), "mt-2026-11-01"); /* 1:30 MST, the repeat */
    assert.equal(key("2026-11-02T06:59:59Z"), "mt-2026-11-01"); /* 23:59:59 MST */
    assert.equal(key("2026-11-02T07:00:00Z"), "mt-2026-11-02"); /* midnight MST */
  });

  it("DST starts Mar 14 2027: the 23-hour day", () => {
    assert.equal(key("2027-03-14T06:59:59Z"), "mt-2027-03-13");
    assert.equal(key("2027-03-14T07:00:00Z"), "mt-2027-03-14"); /* 00:00 MST */
    assert.equal(key("2027-03-14T09:00:00Z"), "mt-2027-03-14"); /* 3:00 MDT, 2 AM skipped */
    assert.equal(key("2027-03-15T05:59:59Z"), "mt-2027-03-14");
    assert.equal(key("2027-03-15T06:00:00Z"), "mt-2027-03-15");
  });

  it("deploy switchover: an old UTC-keyed document at or over the limit neither throws nor locks anyone out", async () => {
    const c = conversations();
    seed(c);
    const utcKey = new Date().toISOString().slice(0, 10);
    c.store.set(`users/owner/coachUsage/${utcKey}`, { replies: 1000 });
    c.store.set(`users/owner/coachUsage/garbage`, { replies: "x" });
    assert.equal(await c.repo.repliesToday("owner"), 0);
    const outcome = await pipeline(c, { dailyLimit: 3 }).ask();
    assert.equal(outcome.problem, null);
    assert.equal(dailyCount(c), 1, "counting starts fresh under the mt- key");
    assert.equal(c.store.get(`users/owner/coachUsage/${utcKey}`)!.replies, 1000, "the old document is left alone");
  });
});

describe("COACH-CAP-001 decisions and wiring", () => {
  it("reserve and release decide from the count alone", () => {
    assert.deepEqual(cap.reserveUnit(19), { ok: true, next: 20, left: 0 });
    assert.deepEqual(cap.reserveUnit(20), { ok: false });
    assert.deepEqual(cap.reserveUnit("x"), { ok: true, next: 1, left: 19 });
    assert.equal(cap.releaseUnit(0), 0);
    assert.equal(cap.releaseUnit(5), 4);
    assert.equal(cap.trialIsCapped({ verified: true, ledgerMarker: undefined, billingMarker: 1 }), false);
    assert.equal(cap.trialIsCapped({ verified: false, ledgerMarker: undefined, billingMarker: 1 }), true);
  });

  it("the actions wire both allowances, and the problem maps to the screen", () => {
    const actions = read("app/app/ai-coach/conversation-actions.ts");
    for (const line of ["reserveDaily: reserveDailyReply,", "releaseDaily: releaseDailyReply,", "trialCap: reserveCoachTrialReply,"]) assert.ok(actions.includes(line), line);
    assert.equal(problemFor("trial-limit"), "trial-limit");
    assert.equal(problemFor("limit"), "limit");
  });

  it("the room shows the limit notice with See plans to /pricing, and the counter only when a number is given", () => {
    const view = read("components/app/coach/room/ConversationView.tsx");
    assert.match(view, /case "trial-limit":[\s\S]*?title=\{COACH_CAP_COPY\.limitReached\}[\s\S]*?href=\{COACH_CAP_COPY\.buttonHref\}[\s\S]*?\{COACH_CAP_COPY\.button\}/u);
    assert.match(view, /trialRepliesLeft !== null \? <p className="text-faint">\{trialRepliesLeftLabel\(trialRepliesLeft\)\}<\/p> : null/u);
    assert.match(view, /trialRepliesLeft: initialTrialRepliesLeft = null/u, "absent means hidden");
    /* The daily-limit refusal has its own notice (CR-009), from the constants file. */
    assert.match(view, /case "limit":\s*return <ReplyNotice portrait=\{portrait\} title=\{dailyLimitTitle\(coachName\)\} detail=\{COACH_CAP_COPY\.dailyLimitDetail\} \/>;/u);
    const page = read("app/app/ai-coach/(workspace)/conversations/[id]/page.tsx");
    assert.match(page, /coachTrialRepliesLeft\(user\.uid\)/u);
    assert.match(page, /trialRepliesLeft=\{trialRepliesLeft\}/u);
    assert.equal(COACH_CAP_COPY.buttonHref, "/pricing");
    assert.equal(COACH_CAP_COPY.button, "See plans");
    assert.equal(trialRepliesLeftLabel(7), "7 of 20 trial replies left");
  });

  it("every trial-cap string lives only in lib/coach-cap-copy.ts", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx|md|mdx|json)$/u.test(name)) files.push(path);
      }
    };
    for (const dir of ["app", "components", "lib"]) walk(dir);
    const strings = [COACH_CAP_COPY.limitReached, "trial replies left", COACH_CAP_COPY.pricingLine];
    for (const file of files) {
      if (file === join("lib", "coach-cap-copy.ts")) continue;
      const text = readFileSync(file, "utf8");
      for (const s of strings) assert.ok(!text.includes(s), `${file} repeats "${s}"`);
    }
    assert.equal(COACH_TRIAL_CAP, 20);
    assert.ok(COACH_CAP_COPY.limitReached.includes(String(COACH_TRIAL_CAP)) && COACH_CAP_COPY.counter.includes(String(COACH_TRIAL_CAP)));
  });
});

describe("COACH-CAP-001 daily limit notice (CR-009)", () => {
  it("fills the approved wording", () => {
    assert.equal(dailyLimitTitle("Nora"), "That's all Nora can reply to today");
    assert.equal(COACH_CAP_COPY.dailyLimitDetail, "There's a daily limit on Coach replies. What you wrote is saved; ask again tomorrow.");
  });

  it("the trial refusal maps to the trial notice, the daily refusal to the daily notice", () => {
    assert.equal(problemFor("trial-limit"), "trial-limit");
    assert.equal(problemFor("limit"), "limit");
    const view = read("components/app/coach/room/ConversationView.tsx");
    const trial = view.slice(view.indexOf('case "trial-limit":'), view.indexOf('case "blocked":'));
    assert.ok(trial.includes("COACH_CAP_COPY.limitReached") && !trial.includes("dailyLimit"));
  });
});

describe("COACH-CAP-001 (Kai low): reopening after the trial cap", () => {
  it("a capped trial with 0 left and an unanswered message opens on the trial notice; anyone else as before", () => {
    const view = read("components/app/coach/room/ConversationView.tsx");
    assert.match(view, /awaitingReply\(initialMessages\) \? \(initialTrialRepliesLeft === 0 \? "trial-limit" : modelReady \? "waiting" : "unconfigured"\) : null/u);
    assert.match(view, /trialRepliesLeft: initialTrialRepliesLeft = null/u, "bypass and pre-release trials pass null, never 0");
    const page = read("app/app/ai-coach/(workspace)/conversations/[id]/page.tsx");
    assert.match(page, /trialRepliesLeft=\{trialRepliesLeft\}/u);
  });
});
