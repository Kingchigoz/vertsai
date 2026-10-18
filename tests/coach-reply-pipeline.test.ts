import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import { CONTEXT_BUDGET, boundedMessages, buildCoachPrompt, coachRequest } from "../lib/coach-ai.ts";
import { classifyProviderError, problemFor } from "../lib/coach-errors.ts";
import * as model from "../lib/coach-model.ts";
import { SOPHIA_MODEL } from "../lib/support/prompt.ts";
import { runCoachReply, type ReplyDeps } from "../lib/coach-reply.ts";
import * as room from "../lib/coach-room.ts";
import type { CoachMessage, FactSheet } from "../lib/coach-room.ts";

/*
 * The coach reply pipeline (lib/coach-reply) over the real conversation repository, run
 * against an in-memory Admin SDK whose transactions behave like Firestore's: optimistic,
 * retried when a document they read changed before they committed. The model is a spy.
 * No credentials, no database, no Gemini.
 */

type Data = Record<string, unknown>;

function harness() {
  const store = new Map<string, Data>();
  const versions = new Map<string, number>();
  let auto = 0;
  /* Per async context, so a request in another transaction at the same moment is not mistaken for this one. */
  const transactionContext = new AsyncLocalStorage<boolean>();
  const stats = { transactionRuns: 0, failNextCommit: 0 };

  const write = (path: string, data: Data | undefined) => {
    if (data === undefined) store.delete(path);
    else store.set(path, structuredClone(data));
    versions.set(path, (versions.get(path) ?? 0) + 1);
  };

  function snapshot(path: string) {
    const data = store.get(path);
    return { id: path.split("/").at(-1)!, exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined), get: (f: string) => data?.[f] };
  }

  function doc(path: string) {
    return {
      path,
      id: path.split("/").at(-1)!,
      collection: (name: string) => collection(`${path}/${name}`),
      get: async () => snapshot(path),
      set: async (data: Data, options?: { merge?: boolean }) => write(path, options?.merge ? { ...store.get(path), ...data } : data),
      update: async (data: Data) => write(path, { ...store.get(path), ...data }),
      delete: async () => write(path, undefined),
    };
  }

  function collection(path: string) {
    const query = {
      orderBy: () => query,
      limit: () => query,
      select: () => query,
      where: () => query,
      get: async () => ({
        docs: [...store.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/")).map(snapshot),
      }),
    };
    return { ...query, doc: (id?: string) => doc(`${path}/${id ?? `auto${++auto}`}`) };
  }

  const db = {
    collection,
    runTransaction: async <T,>(fn: (t: unknown) => Promise<T>) => {
      for (let run = 0; run < 5; run += 1) {
        stats.transactionRuns += 1;
        const reads = new Map<string, number>();
        const writes: (() => void)[] = [];
        const transaction = {
          get: async (target: { path?: string; get: () => Promise<unknown> }) => {
            if (target.path) reads.set(target.path, versions.get(target.path) ?? 0);
            return target.get();
          },
          set: (ref: { path: string }, data: Data, options?: { merge?: boolean }) =>
            writes.push(() => write(ref.path, options?.merge ? { ...store.get(ref.path), ...data } : data)),
          update: (ref: { path: string }, data: Data) => writes.push(() => write(ref.path, { ...store.get(ref.path), ...data })),
        };
        const result = await transactionContext.run(true, () => fn(transaction));
        if (stats.failNextCommit > 0) {
          stats.failNextCommit -= 1;
          continue;
        }
        if ([...reads].some(([path, version]) => (versions.get(path) ?? 0) !== version)) continue;
        for (const apply of writes) apply();
        return result;
      }
      throw new Error("transaction contention");
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { randomUUID: () => `uuid${++auto}` },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/coach-room": room,
    "@/lib/coach-model": model,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/coach-conversations.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    Date,
    Error,
    console,
  });
  return { repo: exports as typeof import("../lib/firestore/coach-conversations.ts"), store, stats, inTransaction: () => transactionContext.getStore() === true };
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

const OK_RESPONSE = { candidates: [{ content: { parts: [{ text: "What made you take it?" }] }, finishReason: "STOP" }] };

function pipeline(
  h: ReturnType<typeof harness>,
  respond: () => Promise<unknown> = async () => OK_RESPONSE,
  verify: (token: string) => Promise<boolean> = async (token) => token.startsWith("good-token"),
  enabled = true,
) {
  const verified: string[] = [];
  const dispatches: { token: string; insideTransaction: boolean }[] = [];
  const logs: string[] = [];
  const deps: ReplyDeps = {
    enabled: () => enabled,
    coachFor: (conversation) => coachById(conversation.coachId)!,
    getConversation: h.repo.getConversation,
    activeCommitments: async () => [],
    repliesToday: h.repo.repliesToday,
    dailyLimit: 100, /* injected stand-in; the real limit is DAILY_REPLY_LIMIT (COACH-CAP-001) */
    countReply: h.repo.countReply,
    verifyAppCheck: (token) => (verified.push(token), verify(token)),
    reserve: h.repo.reserveReply,
    complete: h.repo.completeReply,
    settle: h.repo.settleReplyAttempt,
    dispatch: async (_prompt, token) => {
      dispatches.push({ token, insideTransaction: h.inTransaction() });
      return respond();
    },
    log: (line) => logs.push(line),
  };
  const ask = (overrides: Partial<Parameters<typeof runCoachReply>[1]> = {}) =>
    runCoachReply(deps, { uid: "owner", profile, conversationId: "c1", appCheckToken: "good-token", retryOf: null, ...overrides });
  return { deps, dispatches, logs, ask, verified };
}

const trader = (id: string, text = "I took the trade early."): CoachMessage => ({ id, role: "trader", origin: "trader", text, at: "2026-10-05T00:00:00.000Z" });

function seed(h: ReturnType<typeof harness>, messages: CoachMessage[] = [trader("m1")], extra: Data = {}) {
  h.store.set("users/owner/coachConversations/c1", {
    version: 1,
    coachId: "male",
    subject: { kind: "open" },
    title: "Conversation",
    facts: null,
    factsAt: null,
    messages,
    messageCount: messages.length,
    preview: "",
    replyAttempt: null,
    createdAt: "2026-10-05T00:00:00.000Z",
    updatedAt: "2026-10-05T00:00:00.000Z",
    ...extra,
  });
}

const stored = (h: ReturnType<typeof harness>) => room.readConversation("c1", h.store.get("users/owner/coachConversations/c1"))!;
const modelMessages = (h: ReturnType<typeof harness>) => stored(h).messages.filter((m) => m.origin === "model");

describe("who may cause a generation", () => {
  it("1. without a verified session: no model call", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h);
    const outcome = await p.ask({ uid: null });
    assert.equal(outcome.category, "session");
    assert.equal(p.dispatches.length, 0);
  });

  it("2. without a valid App Check token: no model call and no reservation", async () => {
    for (const appCheckToken of [undefined, "", "forged-token", "x".repeat(5000), 42]) {
      const h = harness();
      seed(h);
      const p = pipeline(h);
      const outcome = await p.ask({ appCheckToken });
      assert.equal(outcome.category, "app-check");
      assert.equal(p.dispatches.length, 0);
      assert.equal(stored(h).replyAttempt, null);
    }
  });

  it("3. another trader's conversation: does not resolve, no model call, nothing written", async () => {
    const h = harness();
    seed(h);
    const before = structuredClone(h.store.get("users/owner/coachConversations/c1"));
    const p = pipeline(h);
    const outcome = await p.ask({ uid: "intruder" });
    assert.equal(outcome.category, "not-found");
    assert.equal(p.dispatches.length, 0);
    assert.deepEqual(h.store.get("users/owner/coachConversations/c1"), before);
    assert.ok(![...h.store.keys()].some((k) => k.startsWith("users/intruder/")));
  });
});

describe("one reply, one generation", () => {
  it("4. two simultaneous requests for the same reply reach the model once", async () => {
    const h = harness();
    seed(h);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const p = pipeline(h, async () => (await gate, OK_RESPONSE));
    const first = p.ask();
    const second = p.ask();
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const outcomes = await Promise.all([first, second]);
    assert.equal(p.dispatches.length, 1);
    assert.ok(p.dispatches.every((d) => !d.insideTransaction));
    assert.deepEqual(outcomes.map((o) => o.dispatched).sort(), [0, 1]);
    assert.ok(outcomes.some((o) => o.category === "in-progress" && o.problem === "waiting"));
    assert.equal(modelMessages(h).length, 1);
  });

  it("4b. the trader cannot add a message while a reply is being generated", async () => {
    const h = harness();
    seed(h, [trader("m1")], { replyAttempt: { id: "a1", forMessageId: "m1", status: "dispatching", reason: null, at: new Date().toISOString() } });
    await assert.rejects(h.repo.appendMessages("owner", "c1", 1, [trader("m2", "Hello?")]), h.repo.ReplyInProgressError);
  });

  it("5. asking again once the reply is stored returns it and generates nothing", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h);
    const first = await p.ask();
    assert.equal(first.dispatched, 1);
    const again = await p.ask({ retryOf: "an-old-attempt" });
    assert.equal(again.dispatched, 0);
    assert.equal(again.problem, null);
    assert.equal(p.dispatches.length, 1);
    /* Completing the same attempt twice stores it once. */
    const attemptId = modelMessages(h)[0].id;
    const repeat = await h.repo.completeReply("owner", "c1", attemptId, "Another text");
    assert.equal(repeat.kind, "stored");
    assert.equal(modelMessages(h).length, 1);
    assert.equal(modelMessages(h)[0].text, "What made you take it?");
  });

  it("6. a retried reservation transaction does not call the model, and the model is called once after commit", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h);
    h.stats.failNextCommit = 1;
    const runsBefore = h.stats.transactionRuns;
    const outcome = await p.ask();
    assert.equal(outcome.dispatched, 1);
    assert.equal(p.dispatches.length, 1);
    assert.ok(h.stats.transactionRuns - runsBefore >= 3, "reservation ran twice, then completion");
    assert.equal(p.dispatches[0].insideTransaction, false, "the model is never called inside a transaction");
  });

  it("7. an unknown outcome is never generated again by itself", async () => {
    const h = harness();
    seed(h);
    const timeout = Object.assign(new Error("timed out"), { name: "AbortError" });
    const p = pipeline(h, async () => {
      throw timeout;
    });
    const outcome = await p.ask();
    assert.equal(outcome.category, "ambiguous");
    assert.equal(outcome.problem, "failed");
    assert.equal(stored(h).replyAttempt?.status, "unresolved");
    /* Sending, reopening or a second tab: nothing is re-sent. */
    const again = await p.ask();
    assert.equal(again.category, "unresolved");
    assert.equal(p.dispatches.length, 1);
    /* Only the trader explicitly asking again, naming that attempt, starts one more, and only one. */
    assert.ok(outcome.retryOf);
    const asked = pipeline(h);
    await Promise.all([asked.ask({ retryOf: outcome.retryOf }), asked.ask({ retryOf: outcome.retryOf })]);
    assert.equal(asked.dispatches.length, 1);
  });

  it("7b. an attempt left dispatching by a dead process reads as unresolved, not in flight", async () => {
    const h = harness();
    const old = new Date(Date.now() - model.REPLY_STALE_MS - 1000).toISOString();
    seed(h, [trader("m1")], { replyAttempt: { id: "a1", forMessageId: "m1", status: "dispatching", reason: null, at: old } });
    const p = pipeline(h);
    assert.equal((await p.ask()).category, "unresolved");
    assert.equal(p.dispatches.length, 0);
  });

  it("8. a conversation already answered generates nothing when it is opened or asked again", async () => {
    const h = harness();
    seed(h, [trader("m1"), { id: "r1", role: "coach", origin: "model", text: "Why then?", at: "2026-10-05T00:01:00.000Z" }]);
    const p = pipeline(h);
    for (let i = 0; i < 3; i += 1) assert.equal((await p.ask({ retryOf: "r1" })).dispatched, 0);
    assert.equal(p.dispatches.length, 0);
  });

  it("8b. no page, layout or component can reach the model: only the conversation actions call the pipeline", () => {
    const walk = (dir: string): string[] =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.(ts|tsx)$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
      );
    const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const callers = [...walk("app"), ...walk("components"), ...walk("lib")].filter((file) => /runCoachReply|dispatchCoachPrompt/.test(read(file)));
    /* The dev-only probe actions call the provider directly with synthetic prompts; they refuse outside development. */
    assert.deepEqual(callers.sort(), ["app/app/ai-coach/conversation-actions.ts", "app/dev/app-check/scenario-action.ts", "app/dev/app-check/server-probe-action.ts", "lib/coach-provider.ts", "lib/coach-reply.ts"].sort());
    for (const dev of ["app/dev/app-check/scenario-action.ts", "app/dev/app-check/server-probe-action.ts"]) {
      assert.match(read(dev), /process\.env\.NODE_ENV !== "development"/, dev);
    }
    for (const page of ["app/app/ai-coach/(workspace)/page.tsx", "app/app/ai-coach/(workspace)/conversations/[id]/page.tsx"]) {
      assert.match(read(page), /import \{ coachModelConfigured \} from "@\/lib\/coach-provider";/, page);
    }
  });

  it("a reply cut off by the output limit is not stored, and is not re-sent by itself", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h, async () => ({ candidates: [{ content: { parts: [{ text: "You held it, but" }] }, finishReason: "MAX_TOKENS" }] }));
    const outcome = await p.ask();
    assert.equal(outcome.category, "truncated");
    assert.equal(modelMessages(h).length, 0);
    assert.equal(stored(h).replyAttempt?.status, "failed");
    assert.equal((await p.ask()).dispatched, 0);
  });
});

describe("an explicit retry is good once (Astra's reproductions)", () => {
  const timeout = () => Promise.reject(Object.assign(new Error("timed out"), { name: "AbortError" }));

  it("replaying the identical ask-again request after it timed out does not dispatch again", async () => {
    const h = harness();
    seed(h);
    const first = await pipeline(h, timeout).ask();
    assert.equal(first.category, "ambiguous");
    const retry = { retryOf: first.retryOf, appCheckToken: "good-token-retry" };

    const retrying = pipeline(h, timeout);
    const original = await retrying.ask(retry);
    assert.equal(original.dispatched, 1, "the retry itself is allowed once");
    assert.equal(original.category, "ambiguous");
    const replay = await retrying.ask(retry);
    assert.equal(replay.dispatched, 0, "the same retry, replayed, is refused");
    assert.equal(retrying.dispatches.length, 1);
    assert.notEqual(original.retryOf, first.retryOf, "the next retry needs the new attempt's identity");
  });

  it("two copies of the same ask-again, the second verified only after the first timed out, dispatch once", async () => {
    const h = harness();
    seed(h);
    const first = await pipeline(h, timeout).ask();
    let firstDone!: () => void;
    const firstFinished = new Promise<void>((resolve) => (firstDone = resolve));
    const retrying = pipeline(h, timeout, async (token) => {
      if (token === "good-token-late") await firstFinished;
      return token.startsWith("good-token");
    });
    const late = retrying.ask({ retryOf: first.retryOf, appCheckToken: "good-token-late" });
    const early = await retrying.ask({ retryOf: first.retryOf, appCheckToken: "good-token-early" });
    assert.equal(early.dispatched, 1);
    assert.equal(stored(h).replyAttempt?.status, "unresolved");
    firstDone();
    assert.equal((await late).dispatched, 0);
    assert.equal(retrying.dispatches.length, 1);
  });

  it("a retry is bound to its attempt: no retry identity, or another one, replaces nothing", async () => {
    const h = harness();
    seed(h);
    const first = await pipeline(h, timeout).ask();
    const p = pipeline(h);
    assert.equal((await p.ask({ retryOf: null })).dispatched, 0);
    assert.equal((await p.ask({ retryOf: "someone-elses-attempt" })).dispatched, 0);
    assert.equal((await p.ask({ retryOf: first.retryOf, uid: "intruder" })).dispatched, 0);
    assert.equal(p.dispatches.length, 0);
    assert.equal((await p.ask({ retryOf: first.retryOf })).dispatched, 1);
    assert.equal(modelMessages(h).length, 1);
  });
});

describe("malformed and cleaned-empty replies (Astra's reproductions)", () => {
  const shapes: [string, unknown, string][] = [
    ["parts: {}", { candidates: [{ content: { parts: {} }, finishReason: "STOP" }] }, "malformed"],
    ["parts: [null]", { candidates: [{ content: { parts: [null] }, finishReason: "STOP" }] }, "malformed"],
    ["candidates: {}", { candidates: {} }, "malformed"],
    ["content: 'x'", { candidates: [{ content: "x" }] }, "malformed"],
    ["cleanup-only '#'", { candidates: [{ content: { parts: [{ text: "#" }] }, finishReason: "STOP" }] }, "empty"],
    ["cleanup-only headings and blank lines", { candidates: [{ content: { parts: [{ text: "## \n\n#\n" }] }, finishReason: "STOP" }] }, "empty"],
  ];

  for (const [name, response, category] of shapes) {
    it(`${name}: settles as ${category}, stores nothing, leaves nothing dispatching`, async () => {
      const h = harness();
      seed(h);
      const p = pipeline(h, async () => response);
      const outcome = await p.ask();
      assert.equal(outcome.category, category);
      assert.equal(outcome.problem, "failed");
      assert.equal(outcome.dispatched, 1);
      assert.equal(modelMessages(h).length, 0);
      assert.equal(stored(h).replyAttempt?.status, "failed");
      assert.equal(stored(h).replyAttempt?.reason, category);
    });
  }

  it("a valid reply is still stored", async () => {
    const h = harness();
    seed(h);
    const outcome = await pipeline(h).ask();
    assert.equal(outcome.problem, null);
    assert.deepEqual(modelMessages(h).map((m) => m.text), ["What made you take it?"]);
    assert.equal(stored(h).replyAttempt, null);
  });

  it("the repository itself refuses to store an empty coach reply", async () => {
    const h = harness();
    seed(h, [trader("m1")], { replyAttempt: { id: "a1", forMessageId: "m1", status: "dispatching", reason: null, at: new Date().toISOString() } });
    for (const text of ["", "   ", "\n"]) assert.equal((await h.repo.completeReply("owner", "c1", "a1", text)).kind, "refused");
    assert.equal(modelMessages(h).length, 0);
  });
});

describe("evidence that came back incomplete (Astra's reproduction)", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Row ${i}`, value: `${i}` }));
  const conversationWith = (facts: unknown) => room.readConversation("c1", { coachId: "male", subject: { kind: "open" }, title: "t", facts, factsAt: "2026-10-05T00:00:00.000Z", messages: [trader("m1")], createdAt: "2026-10-05T00:00:00.000Z", updatedAt: "2026-10-05T00:00:00.000Z" })!;

  it("41 stored rows: 40 kept, the loss reported, and the evidence marked partial in the prompt", () => {
    const conversation = conversationWith({ headline: "Synthetic", sections: [{ title: "Trades", rows: rows(41) }], gaps: [] });
    assert.equal(conversation.facts!.sections[0].rows.length, 40);
    assert.equal(conversation.facts!.omitted, 1);
    assert.equal(room.sheetComplete(conversation.facts!), false);
    const built = buildCoachPrompt(coachById("male")!, profile, conversation, []);
    assert.ok(built.ok);
    assert.equal(built.evidence, "partial");
    assert.match(built.prompt.system, /stored sheet came back incomplete: 1 item is missing or shortened\. Do not treat what is above as complete/);
  });

  it("a sheet within every limit is complete and says nothing about loss", () => {
    const conversation = conversationWith({ headline: "Synthetic", sections: [{ title: "Trades", rows: rows(40) }], gaps: ["One gap."] });
    assert.equal(conversation.facts!.omitted, undefined);
    const built = buildCoachPrompt(coachById("male")!, profile, conversation, []);
    assert.ok(built.ok);
    assert.equal(built.evidence, "complete");
    assert.doesNotMatch(built.prompt.system, /incomplete|not shown to you/);
  });

  it("counts every other normalisation loss too", () => {
    const cases: [string, unknown, number][] = [
      ["13 sections", { headline: "h", sections: Array.from({ length: 13 }, () => ({ title: "s", rows: rows(2) })), gaps: [] }, 3],
      ["a value over 1200 characters", { headline: "h", sections: [{ title: "s", rows: [{ label: "l", value: "v".repeat(1201) }] }], gaps: [] }, 1],
      ["a label over 120 characters", { headline: "h", sections: [{ title: "s", rows: [{ label: "l".repeat(121), value: "v" }] }], gaps: [] }, 1],
      ["a malformed row", { headline: "h", sections: [{ title: "s", rows: [{ label: "l" }, null, { label: "ok", value: "1" }] }], gaps: [] }, 2],
      ["a malformed section", { headline: "h", sections: [{ rows: rows(3) }, { title: "s", rows: rows(1) }], gaps: [] }, 4],
      ["9 gaps", { headline: "h", sections: [], gaps: Array.from({ length: 9 }, (_, i) => `gap ${i}`) }, 1],
      ["a headline over 200 characters", { headline: "h".repeat(201), sections: [], gaps: [] }, 1],
      ["an earlier loss, stored", { headline: "h", sections: [], gaps: [], omitted: 2 }, 2],
    ];
    for (const [name, raw, omitted] of cases) assert.equal(room.readFactSheet(raw)?.omitted, omitted, name);
    assert.equal(room.readFactSheet({ sections: [] }), null, "no headline: refused rather than shown");
  });
});

describe("a reply that states a figure Vertsai did not give it", () => {
  it("is counted and logged as a count only, never the figure, and is still stored (not yet refused)", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h, async () => ({ candidates: [{ content: { parts: [{ text: "Your planned trades netted +$52.50, so the plan worked." }] }, finishReason: "STOP" }] }));
    const outcome = await p.ask();
    assert.equal(outcome.derivedFigures, 1);
    assert.ok(p.logs.includes("[coach] reply states 1 figure(s) Vertsai did not give it"));
    assert.doesNotMatch(p.logs.join("\n"), /52\.50/);
    assert.equal(modelMessages(h).length, 1);
  });

  it("is not flagged when the figure is in Vertsai's evidence or the trader's own words", async () => {
    const h = harness();
    seed(h, [trader("m1", "I lost $85.00 today, why?")]);
    const p = pipeline(h, async () => ({ candidates: [{ content: { parts: [{ text: "You said $85.00. What happened first?" }] }, finishReason: "STOP" }] }));
    assert.equal((await p.ask()).derivedFigures, 0);
  });
});

describe("what one request may hold", () => {
  const huge: FactSheet = {
    headline: "Synthetic sheet",
    sections: Array.from({ length: 12 }, (_, s) => ({ title: `Section ${s}`, rows: Array.from({ length: 40 }, (_, r) => ({ label: `Row ${s}.${r}`, value: "x".repeat(1200) })) })),
    gaps: ["Synthetic gap."],
  };
  const history: CoachMessage[] = Array.from({ length: 159 }, (_, i) =>
    i % 2 ? { id: `c${i}`, role: "coach", origin: "model", text: `coach ${i} `.padEnd(3000, "y"), at: "2026-10-05T00:00:00.000Z" } : trader(`t${i}`, `trader ${i} `.padEnd(2000, "z")),
  );
  const latest = trader("latest", "LATEST: I moved my stop again today. ".padEnd(2000, "!"));
  const conversation = { subject: { kind: "week" as const, accountId: "a", weekStart: "2026-09-28" }, facts: huge, factsAt: "2026-10-05T00:00:00.000Z", messages: [...history, latest] };
  const longProfile: CoachProfile = { ...profile, note: "n".repeat(500), preferredName: "N".repeat(40), focus: ["discipline", "entries", "exits"] };
  const commitments = Array.from({ length: 5 }, (_, i) => ({ text: `${i} `.padEnd(160, "c") }));

  it("9. never exceeds the aggregate budget, however large the conversation, evidence and brief", () => {
    const built = buildCoachPrompt(coachById("male")!, longProfile, conversation, commitments);
    assert.ok(built.ok);
    const size = built.prompt.system.length + built.prompt.turns.reduce((sum, t) => sum + t.text.length, 0);
    assert.ok(size <= CONTEXT_BUDGET.total, `${size} > ${CONTEXT_BUDGET.total}`);
    assert.ok(built.omittedMessages > 0 && built.omittedFactRows > 0);
    assert.match(built.prompt.system, /Earlier messages in this conversation are not shown to you/);
    assert.match(built.prompt.system, /more rows are not shown to you\. Do not treat what is above as complete/);
    assert.equal(built.prompt.system.match(/^- \d /gm)?.length, 3, "at most three commitments");
  });

  it("10. the trader's latest message always survives, whole", () => {
    const built = buildCoachPrompt(coachById("male")!, longProfile, conversation, commitments);
    assert.ok(built.ok);
    assert.equal(built.prompt.turns.at(-1)!.role, "user");
    assert.ok(built.prompt.turns.at(-1)!.text.endsWith(latest.text));
    assert.equal(built.prompt.turns[0].role, "user", "still starts with the trader");
  });

  it("refuses, rather than sends, a latest message that could never fit", () => {
    assert.equal(boundedMessages([trader("a", "short"), trader("b", "x".repeat(50))], 40), null);
  });
});

describe("what a failure says", () => {
  const secret = "SECRET-PROMPT the trader's words and AIzaSyFAKEKEY";
  const fetchError = (status: number, message = secret) => Object.assign(new Error(message), { code: "fetch-error", customErrorData: { status } });

  it("classifies every kind of provider failure, and whether a generation may have happened", () => {
    const table: [unknown, string, string][] = [
      [fetchError(401), "app-check", "rejected"],
      [fetchError(403, "App Check token is invalid"), "app-check", "rejected"],
      [fetchError(429), "throttled", "rejected"],
      [fetchError(429, "billing account disabled"), "config", "rejected"],
      [fetchError(503), "unavailable", "rejected"],
      [fetchError(500), "unavailable", "rejected"],
      [fetchError(504), "ambiguous", "unknown"],
      [fetchError(403, "PERMISSION_DENIED"), "config", "rejected"],
      [fetchError(400, "input token count exceeds the maximum"), "oversized", "rejected"],
      [Object.assign(new Error("x"), { code: "api-not-enabled" }), "config", "none"],
      [Object.assign(new Error("x"), { name: "AbortError" }), "ambiguous", "unknown"],
      [Object.assign(new Error("socket hang up"), { code: "error" }), "ambiguous", "unknown"],
      ["something odd", "ambiguous", "unknown"],
    ];
    for (const [error, category, dispatch] of table) {
      const result = classifyProviderError(error);
      assert.equal(result.category, category, String((error as Error).message ?? error));
      assert.equal(result.dispatch, dispatch, String((error as Error).message ?? error));
    }
    assert.equal(problemFor("throttled"), "failed");
    assert.equal(problemFor("blocked"), "blocked");
  });

  it("11. never passes provider text to the trader or the log", async () => {
    for (const status of [400, 401, 403, 429, 500, 503, 504]) {
      const h = harness();
      seed(h);
      const p = pipeline(h, async () => {
        throw fetchError(status);
      });
      const outcome = await p.ask();
      const visible = JSON.stringify({ outcome, logs: p.logs, stored: h.store.get("users/owner/coachConversations/c1") });
      assert.doesNotMatch(visible, /SECRET-PROMPT|AIza|trader's words/, `status ${status}`);
      assert.ok(["failed", "unconfigured", "blocked"].includes(String(outcome.problem)));
    }
  });
});

describe("the model configuration", () => {
  it("12. sends no sampling parameters, and thinks at LOW", () => {
    const config = coachRequest({ system: "s", turns: [] }).generationConfig as Record<string, unknown>;
    for (const key of ["temperature", "topK", "topP", "frequencyPenalty", "presencePenalty", "candidateCount"]) assert.ok(!(key in config), key);
    assert.deepEqual(config, { maxOutputTokens: model.COACH_MAX_OUTPUT_TOKENS, thinkingConfig: { thinkingLevel: "LOW" } });
  });

  it("13. names each approved model only in its declared configuration or production pin", () => {
    const walk = (dir: string): string[] =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.(ts|tsx)$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
      );
    const naming = [...walk("app"), ...walk("components"), ...walk("lib")].filter((file) => /gemini-\d/.test(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")));
    /*
     * Insights and Home's day note (handoff 4ac) are separate AI systems. Sophia also has her own
     * model selection and a literal production approval pin that must match Coach's model.
     */
    assert.deepEqual(naming.sort(), ["lib/coach-model.ts", "lib/home/day-note-model.ts", "lib/insights/model.ts", "lib/support/prompt.ts", "lib/support/provider.ts"]);
    assert.equal(model.COACH_MODEL, "gemini-3.8-flash");
    assert.equal(SOPHIA_MODEL, model.COACH_MODEL);
    const productionPin = source("lib/support/provider.ts").match(/export const SOPHIA_PRODUCTION_MODEL = "([^"]+)";/);
    assert.ok(productionPin, "Sophia has an explicit production model approval pin");
    assert.equal(productionPin[1], SOPHIA_MODEL);
  });
});

/* ───────────────────────────────────────────── App Check, wired, with replies off ───── */

const walkSources = (dir: string): string[] =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walkSources(`${dir}/${entry.name}`) : /\.(ts|tsx)$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
  );
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("App Check on the real Coach request path", () => {
  it("1. a missing token: no model call (refused when replies are on; 'can't reply yet' while they are off)", async () => {
    for (const enabled of [true, false]) {
      const h = harness();
      seed(h);
      const p = pipeline(h, undefined, undefined, enabled);
      const outcome = await p.ask({ appCheckToken: undefined });
      assert.equal(outcome.appCheck, "absent");
      assert.equal(outcome.category, enabled ? "app-check" : "unconfigured");
      assert.equal(p.dispatches.length, 0);
      assert.equal(stored(h).replyAttempt, null);
    }
  });

  it("2. an invalid token: verified, refused, no model call, whether replies are on or off", async () => {
    for (const enabled of [true, false]) {
      const h = harness();
      seed(h);
      const p = pipeline(h, undefined, undefined, enabled);
      const outcome = await p.ask({ appCheckToken: "forged-token" });
      assert.deepEqual([outcome.appCheck, outcome.category], ["rejected", "app-check"]);
      assert.deepEqual(p.verified, ["forged-token"]);
      assert.equal(p.dispatches.length, 0);
    }
  });

  it("3. a token for another app or project (refused by the verifier): no model call", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h, undefined, async () => false);
    assert.equal((await p.ask({ appCheckToken: "good-token-other-project" })).category, "app-check");
    assert.equal(p.dispatches.length, 0);
  });

  it("4. no verified session: no verification and no model call", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h);
    assert.equal((await p.ask({ uid: null })).category, "session");
    assert.equal(p.verified.length, 0);
    assert.equal(p.dispatches.length, 0);
  });

  it("5. a valid session and a valid token, with replies disabled: verified, then nothing sent, nothing reserved", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h, undefined, undefined, false);
    for (const retryOf of [null, "some-attempt"]) {
      const outcome = await p.ask({ retryOf });
      assert.equal(outcome.appCheck, "verified");
      assert.equal(outcome.category, "unconfigured");
      assert.equal(outcome.problem, "unconfigured");
    }
    assert.equal(p.dispatches.length, 0);
    assert.equal(stored(h).replyAttempt, null);
    assert.equal(modelMessages(h).length, 0);
  });

  it("6. another trader's conversation, with a valid token: does not resolve, no model call", async () => {
    const h = harness();
    seed(h);
    const p = pipeline(h);
    assert.equal((await p.ask({ uid: "intruder" })).category, "not-found");
    assert.equal(p.dispatches.length, 0);
  });

  it("the uid is never taken from the browser: actions take it from the verified session only", () => {
    const actions = source("app/app/ai-coach/conversation-actions.ts");
    assert.match(actions, /const user = await getSessionUser\(\);/);
    for (const signature of actions.match(/export async function \w+Action\([^)]*\)/g) ?? []) assert.doesNotMatch(signature, /uid/i, signature);
  });
});

describe("tokens are minted only for an intentional request", () => {
  const clients = [...walkSources("app"), ...walkSources("components")].filter((file) => !file.startsWith("app/dev/"));

  it("7. opening Coach, a conversation, history or context mints nothing: only intentional request handlers ask for a token", () => {
    const minting = clients.filter((file) => /coachAppCheckToken|getLimitedUseToken|getFirebaseAppCheck|firebase\/app-check/.test(source(file)));
    assert.deepEqual(minting.sort(), ["components/app/coach/room/ConversationView.tsx", "components/app/coach/room/OpeningStart.tsx", "components/app/support/SophiaAskForm.tsx"]);

    const view = source("components/app/coach/room/ConversationView.tsx");
    const viewCalls = view.split("\n").filter((line) => line.includes("coachAppCheckToken()"));
    assert.equal(viewCalls.length, 2);
    assert.ok(viewCalls.some((line) => /sendMessageAction\(id, messages\.length, text, await coachAppCheckToken\(\)\)/.test(line)));
    assert.ok(viewCalls.some((line) => /requestReplyAction\(id, retryOf, await coachAppCheckToken\(\)\)/.test(line)));

    const opening = source("components/app/coach/room/OpeningStart.tsx");
    assert.equal(opening.match(/coachAppCheckToken\(\)/g)?.length, 1);
    assert.match(opening, /useActionState\(async \(previous: StartState, formData: FormData\) => \{\n\s+const token = await coachAppCheckToken\(\);\n\s+if \(token\) formData\.set\("appCheckToken", token\);/);

    const sophia = source("components/app/support/SophiaAskForm.tsx");
    assert.equal(sophia.match(/await sophiaAppCheckToken\(\)/g)?.length, 1, "one token request for the submitted question");
    assert.match(sophia, /action=\{async \(formData\) => \{\s*try \{\s*formData\.set\("appCheckToken", await sophiaAppCheckToken\(\)\);\s*const result = await askSophiaAction\(formData\);/);
    assert.doesNotMatch(sophia, /use(?:Layout)?Effect\s*\(/, "no Sophia token request during render or effects");

    /* Starting a structured conversation never generates, so it never mints. */
    assert.doesNotMatch(source("components/app/coach/room/StartForm.tsx"), /coachAppCheckToken|appCheckToken/);
  });

  it("8–9. no render, effect, refresh or navigation path can send or retry: each action is called once, from its handler", () => {
    const view = source("components/app/coach/room/ConversationView.tsx");
    assert.equal(view.match(/await sendMessageAction\(/g)?.length, 1);
    assert.equal(view.match(/await requestReplyAction\(/g)?.length, 1);
    const send = view.slice(view.indexOf("function send()"), view.indexOf("function retry()"));
    const retry = view.slice(view.indexOf("function retry()"), view.indexOf("/* Bring the newest thing said"));
    assert.match(send, /sendMessageAction\(/);
    assert.match(retry, /requestReplyAction\(/);
    for (const effect of view.match(/use(Layout)?Effect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g) ?? []) {
      assert.doesNotMatch(effect, /Action\(|coachAppCheckToken|retry\(|send\(/, effect);
    }
    /* The pages that open Coach and a conversation read; they import nothing that mints or sends. */
    for (const page of ["app/app/ai-coach/(workspace)/page.tsx", "app/app/ai-coach/(workspace)/layout.tsx", "app/app/ai-coach/(workspace)/conversations/[id]/page.tsx"]) {
      assert.doesNotMatch(source(page), /coachAppCheckToken|firebase\/app-check|runCoachReply|dispatchCoachPrompt|Action\(/, page);
    }
    /* No App Check activity in the background once a token has been minted. */
    assert.match(source("lib/firebase-app-check.ts"), /isTokenAutoRefreshEnabled: false/);
  });

  it("10. each intentional request hands its token to the server action that spends it, in the request body", () => {
    const actions = source("app/app/ai-coach/conversation-actions.ts");
    assert.match(actions, /reply\(uid, profile, conversation, formData\.get\("appCheckToken"\), null\)/);
    assert.match(actions, /export async function sendMessageAction\(conversationId: string, expectedCount: number, text: string, appCheckToken\?: string\)/);
    assert.match(actions, /reply\(uid, profile, conversation, appCheckToken, null\)/);
    assert.match(actions, /export async function requestReplyAction\(conversationId: string, retryOf: string \| null, appCheckToken\?: string\)/);
    assert.match(actions, /reply\(uid, profile, conversation, appCheckToken, isSafeRecordId\(retryOf\) \? retryOf : null\)/);
    /* Never logged, stored, or put in an address. */
    for (const file of ["app/app/ai-coach/conversation-actions.ts", "lib/coach-reply.ts", "lib/coach-provider.ts", "lib/coach-app-check-client.ts", "components/app/coach/room/ConversationView.tsx", "components/app/coach/room/OpeningStart.tsx"]) {
      const text = source(file);
      assert.doesNotMatch(text, /console\.\w+\([^)]*[Tt]oken\b(?!\s*(?:\$\{)?outcome)/, file);
      assert.doesNotMatch(text, /[?&]appCheckToken=|searchParams\.set\("appCheckToken"|localStorage|sessionStorage/, file);
    }
  });

  it("10b. the client helper returns a fresh token, or nothing where this browser cannot attest, and says nothing", async () => {
    const run = async (appCheck: () => unknown, limited: () => Promise<{ token: string }>) => {
      const logged: unknown[] = [];
      const exports = {};
      const { outputText } = ts.transpileModule(source("lib/coach-app-check-client.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
      const modules: Record<string, unknown> = {
        "firebase/app-check": { getLimitedUseToken: limited },
        "@/lib/firebase-app-check": { getFirebaseAppCheck: appCheck },
      };
      runInNewContext(outputText, {
        exports,
        require: (name: string) => {
          assert.ok(name in modules, `unexpected import ${name}`);
          return modules[name];
        },
        console: new Proxy({}, { get: () => (...args: unknown[]) => logged.push(args) }),
      });
      const value = await (exports as typeof import("../lib/coach-app-check-client.ts")).coachAppCheckToken();
      return { value, logged };
    };
    let minted = 0;
    const ok = await run(() => ({}), async () => (minted += 1, { token: `limited-${minted}` }));
    assert.equal(ok.value, "limited-1");
    assert.deepEqual(ok.logged, []);
    const notHere = await run(() => { throw new Error("App Check is only configured for local development"); }, async () => ({ token: "never" }));
    assert.equal(notHere.value, undefined);
    assert.deepEqual(notHere.logged, []);
    const unregistered = await run(() => ({}), async () => { throw new Error("403 debug token not registered"); });
    assert.equal(unregistered.value, undefined);
    assert.deepEqual(unregistered.logged, []);
  });
});

describe("Finance is prepared only for a reply that will actually be generated", () => {
  it("is prepared after the reservation, once, and never for a refused or duplicate request", async () => {
    const h = harness();
    seed(h, [trader("m1", "How much was my last payout?")]);
    const p = pipeline(h);
    const prepared: string[] = [];
    p.deps.prepareFinance = async (_uid, conversation) => {
      prepared.push(conversation.replyAttempt?.status ?? "none");
      return conversation;
    };
    await p.ask({ appCheckToken: "forged-token" });
    assert.deepEqual(prepared, [], "a refused request reads no Finance");
    await Promise.all([p.ask(), p.ask()]);
    assert.deepEqual(prepared, ["dispatching"], "only the request holding the reservation, after it was taken");
    assert.equal(p.dispatches.length, 1);
  });

  it("builds the prompt from what Finance preparation returns, and replies without it if that fails", async () => {
    const h = harness();
    seed(h, [trader("m1", "How much was my last payout?")]);
    const p = pipeline(h);
    let system = "";
    p.deps.dispatch = async (prompt) => ((system = prompt.system), OK_RESPONSE);
    p.deps.prepareFinance = async (_uid, conversation) => ({ ...conversation, finance: { headline: "Vertsai Finance", sections: [{ title: "Finance: QA Funded 50K (Funded)", rows: [{ label: "Latest payout received", value: "Wed 30 Sep, $13,425.60", source: "record" }] }], gaps: [] }, financeAccountId: "fund1", financeAt: "2026-10-07T00:00:00.000Z" });
    await p.ask();
    assert.match(system, /- Latest payout received: Wed 30 Sep, \$13,425\.60/);

    const h2 = harness();
    seed(h2, [trader("m1", "How much was my last payout?")]);
    const p2 = pipeline(h2);
    p2.deps.prepareFinance = async () => {
      throw new Error("boom");
    };
    const outcome = await p2.ask();
    assert.equal(outcome.dispatched, 1, "the reply still happens");
    assert.ok(p2.logs.some((line) => line.includes("could not prepare Finance")));
  });
});
