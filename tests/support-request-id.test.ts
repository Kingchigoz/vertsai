import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import { issueUsageId, usageExpireAt, usageId } from "../lib/support/rate-limit.ts";
import type { KbArticle } from "../lib/support/kb.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext } from "./helpers/support-memory.ts";

const trader = { uid: "trader-1", email: "trader@example.test" };
const other = { uid: "trader-2", email: "other@example.test" };
const REQUEST_ID = "a1234567-b123-4123-8123-123456789abc";
const ARTICLE: KbArticle = { id: "reset-password", version: 1, title: "Resetting your password", body: "Use Forgot password on the sign-in page.", keywords: ["password", "reset", "forgot"], approved: true, approvedBy: "Ava", approvedAt: "2026-10-17" };
const input = { chatId: null, question: "How do I reset my password?", requestId: REQUEST_ID };

async function within<T>(promise: Promise<T>, waitingFor: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        // Pending duplicates normally poll for one second before returning their claim.
        timer = setTimeout(() => reject(new Error(`Timed out waiting for ${waitingFor}`)), 2000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function model() {
  let calls = 0;
  return {
    options: { articles: [ARTICLE], rephrase: async () => (calls++, "Tap Forgot password when you sign in.") },
    get calls() { return calls; },
  };
}

function assertQuestion(m: ReturnType<typeof memoryContext>, chatId: string | null, count = 1) {
  const messages = m.docs(C.messages).filter((d) => d.chatId === chatId);
  assert.equal(messages.filter((d) => d.from === "trader").length, count);
  assert.equal(messages.filter((d) => d.from === "sophia").length, count);
}

function failNextMessageTransaction(m: ReturnType<typeof memoryContext>, error: Error) {
  const run = m.ctx.store.run;
  m.ctx.store.run = (work) => run(async (tx) => {
    let wroteMessages = false;
    const result = await work({
      ...tx,
      set(collection, doc) {
        tx.set(collection, doc);
        if (collection === C.messages) wroteMessages = true;
      },
    });
    if (wroteMessages) {
      m.ctx.store.run = run;
      throw error;
    }
    return result;
  });
}

describe("QA-F009 Sophia request idempotency", () => {
  it("replays the original new-chat result, with one charge, Q&A pair and model call", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const first = await S.askSophia(m.ctx, trader, input, ai.options);
    assert.deepEqual(await S.askSophia(m.ctx, trader, input, ai.options), first);
    assert.equal(m.docs(C.chats).length, 1);
    assertQuestion(m, first.chatId);
    assert.equal(ai.calls, 1);
    assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 1);
    const request = m.col(C.usage).get(`${trader.uid}__req__${REQUEST_ID}`)!;
    assert.equal(request.pending, false);
    assert.deepEqual(request.result, first);
    assert.deepEqual(request.expireAt, usageExpireAt(m.now));
    // A retry still replays after the original chat ends, before chat-state validation.
    await S.endChat(m.ctx, trader.uid, first.chatId!);
    assert.deepEqual(await S.askSophia(m.ctx, trader, { ...input, chatId: first.chatId }, ai.options), first);
    assert.equal(ai.calls, 1);
  });

  it("adds only one Q&A pair and one use to an existing chat", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const chat = await S.askSophia(m.ctx, trader, { ...input, requestId: undefined }, ai.options);
    const next = { ...input, chatId: chat.chatId };
    const first = await S.askSophia(m.ctx, trader, next, ai.options);
    assert.deepEqual(await S.askSophia(m.ctx, trader, next, ai.options), first);
    assert.equal(first.chatId, chat.chatId);
    assert.equal(m.docs(C.chats).length, 1);
    assertQuestion(m, chat.chatId, 2);
    assert.equal(ai.calls, 2);
    assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 2);
  });

  it("concurrent duplicates return the same completed result and call the model once", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const [first, second] = await Promise.all([
      S.askSophia(m.ctx, trader, input, ai.options),
      S.askSophia(m.ctx, trader, input, ai.options),
    ]);
    assert.deepEqual(first, second);
    assert.equal(m.docs(C.chats).length, 1);
    assertQuestion(m, first.chatId);
    assert.equal(ai.calls, 1);
    assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 1);
  });

  it("a slow model keeps its claim; a duplicate can return the reserved chat id without taking over", { timeout: 5000 }, async () => {
    const m = memoryContext();
    let started!: () => void;
    let finish!: (reply: string) => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const reply = new Promise<string>((resolve) => { finish = resolve; });
    let calls = 0;
    const options = { articles: [ARTICLE], rephrase: async () => { calls++; started(); return reply; } };
    const original = S.askSophia(m.ctx, trader, input, options);
    try {
      await within(ready, "the original model call to start");
      const pending = await within(S.askSophia(m.ctx, trader, input, options), "the duplicate to return the pending chat without waiting for the model gate");
      assert.equal(m.col(C.chats).has(pending.chatId!), false);
      const requestKey = `${trader.uid}__req__${REQUEST_ID.toLowerCase()}`;
      const request = m.col(C.usage).get(requestKey)!;
      assert.ok(request);
      assert.equal(request.pending, true);
      assert.equal((request.result as S.AskResult).chatId, pending.chatId);
      assert.equal(pending.answer, null);
      assert.equal(m.docs(C.messages).length, 0);
      assert.equal(calls, 1);
      assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 1);
      finish("Tap Forgot password when you sign in.");
      const completed = await within(original, "the original request to complete after opening the model gate");
      assert.equal(completed.chatId, pending.chatId);
      assert.equal(m.col(C.usage).get(requestKey)!.pending, false);
      assert.deepEqual(await within(S.askSophia(m.ctx, trader, input, options), "the completed request to replay"), completed);
      assertQuestion(m, completed.chatId);
    } finally {
      finish("Tap Forgot password when you sign in.");
      await within(original, "the original request to settle during cleanup");
    }
  });

  for (const failure of ["final transaction", "synchronous model call"]) {
    it(`cleans up a failed ${failure}, keeps the charge and allows a same-id retry`, { timeout: 5000 }, async () => {
      const m = memoryContext();
      const ai = model();
      const error = new Error(`${failure} failed`);
      if (failure === "final transaction") failNextMessageTransaction(m, error);
      const options = failure === "synchronous model call"
        ? { articles: [ARTICLE], rephrase: () => { throw error; } }
        : ai.options;
      await assert.rejects(within(S.askSophia(m.ctx, trader, input, options), "the failed request"), (actual) => actual === error);
      assert.equal(m.docs(C.chats).length, 0);
      assert.equal(m.docs(C.messages).length, 0);
      const requestKey = `${trader.uid}__req__${REQUEST_ID.toLowerCase()}`;
      assert.equal(m.col(C.usage).has(requestKey), false);
      assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 1);

      const retried = await within(S.askSophia(m.ctx, trader, input, ai.options), "the healthy same-id retry");
      assert.equal(m.docs(C.chats).length, 1);
      assertQuestion(m, retried.chatId);
      assert.equal(m.docs(C.messages).length, 2);
      assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 2);
      assert.equal(m.col(C.usage).get(requestKey)!.pending, false);
      const calls = ai.calls;
      assert.deepEqual(await within(S.askSophia(m.ctx, trader, input, ai.options), "the retry result replay"), retried);
      assert.equal(m.docs(C.chats).length, 1);
      assertQuestion(m, retried.chatId);
      assert.equal(m.docs(C.messages).length, 2);
      assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 2);
      assert.equal(ai.calls, calls);
    });
  }

  it("a failed final transaction preserves an existing chat and its prior messages only", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const first = await within(S.askSophia(m.ctx, trader, { ...input, requestId: undefined }, ai.options), "the existing chat setup");
    const chats = m.docs(C.chats);
    const messages = m.docs(C.messages);
    const error = new Error("existing chat final transaction failed");
    failNextMessageTransaction(m, error);
    await assert.rejects(within(S.askSophia(m.ctx, trader, { ...input, chatId: first.chatId }, ai.options), "the existing chat transaction failure"), (actual) => actual === error);
    assert.deepEqual(m.docs(C.chats), chats);
    assert.deepEqual(m.docs(C.messages), messages);
    assertQuestion(m, first.chatId);
    assert.equal(m.col(C.usage).has(`${trader.uid}__req__${REQUEST_ID.toLowerCase()}`), false);
    assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 2);
  });

  for (const [question, category] of [
    ["Someone hacked my account", "security"],
    ["I want to delete my personal data", "privacy_request"],
  ]) {
    it(`deduplicates concurrent ${category} issues, messages, audit and usage`, { timeout: 5000 }, async () => {
      const m = memoryContext();
      const ai = model();
      const issueInput = { ...input, question };
      const [first, second] = await Promise.all([
        S.askSophia(m.ctx, trader, issueInput, ai.options),
        S.askSophia(m.ctx, trader, issueInput, ai.options),
      ]);
      assert.deepEqual(second, first);
      assert.deepEqual(await S.askSophia(m.ctx, trader, issueInput, ai.options), first);
      const issues = m.docs(C.issues);
      assert.equal(issues.length, 1);
      assert.equal(issues[0]!.id, first.issueId);
      assert.equal(issues[0]!.category, category);
      assert.equal(issues[0]!.urgent, category === "security");
      assert.equal(m.docs(C.messages).length, 2);
      assert.equal(m.docs(C.audit).length, 1);
      assert.equal(m.docs(C.chats).length, 0);
      assert.equal(ai.calls, 0);
      assert.equal(m.col(C.usage).has(usageId(trader.uid, m.now)), false);
      assert.equal(m.col(C.usage).get(issueUsageId(trader.uid, m.now))?.count ?? 0, category === "security" ? 0 : 1);
    });
  }

  it("an issue retry with an existing chat replays before the already-escalated check", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const chat = await S.askSophia(m.ctx, trader, { ...input, requestId: undefined });
    const next = { ...input, chatId: chat.chatId, question: "Someone hacked my account" };
    const first = await S.askSophia(m.ctx, trader, next);
    assert.deepEqual(await S.askSophia(m.ctx, trader, next), first);
    assert.equal(m.docs(C.issues).length, 1);
    assert.equal(m.docs(C.messages).length, 4);
  });

  it("the same request ID belongs independently to each user", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const [first, second] = await Promise.all([
      S.askSophia(m.ctx, trader, input, ai.options),
      S.askSophia(m.ctx, other, input, ai.options),
    ]);
    assert.notEqual(first.chatId, second.chatId);
    assert.equal(m.docs(C.chats).length, 2);
    assert.equal(ai.calls, 2);
    for (const user of [trader, other]) assert.equal(m.col(C.usage).get(usageId(user.uid, m.now))!.count, 1);
  });

  it("accepts uppercase UUID v4 hex and canonicalizes it to the same key", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const first = await S.askSophia(m.ctx, trader, { ...input, requestId: REQUEST_ID.toUpperCase() });
    assert.deepEqual(await S.askSophia(m.ctx, trader, input), first);
    assert.equal(m.docs(C.chats).length, 1);
  });

  it("missing or malformed IDs each keep the fresh-question behavior without errors", { timeout: 5000 }, async () => {
    for (const requestId of [undefined, null, "", "bad-id", REQUEST_ID.replace("-4123-", "-5123-"), REQUEST_ID.replace("-8123-", "-7123-"), ` ${REQUEST_ID} `, 123]) {
      const m = memoryContext();
      const ai = model();
      const first = await S.askSophia(m.ctx, trader, { ...input, requestId }, ai.options);
      const second = await S.askSophia(m.ctx, trader, { ...input, requestId }, ai.options);
      assert.notEqual(first.chatId, second.chatId, String(requestId));
      assert.equal(m.docs(C.chats).length, 2);
      assert.equal(m.docs(C.messages).length, 4);
      assert.equal(ai.calls, 2);
      assert.equal(m.docs(C.usage).length, 1, "no request record");
      assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 2);
    }
  });

  it("replays a limited result without a model, messages or charge; a new request can still proceed", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const first = await S.askSophia(m.ctx, trader, input, { ...ai.options, limit: 0 });
    assert.equal(first.limited, true);
    assert.deepEqual(await S.askSophia(m.ctx, trader, input, ai.options), first);
    assert.equal(ai.calls, 0);
    assert.equal(m.docs(C.messages).length, 0);
    assert.equal(m.docs(C.chats).length, 0);
    assert.equal(m.col(C.usage).has(usageId(trader.uid, m.now)), false);
    const next = await S.askSophia(m.ctx, trader, { ...input, requestId: "b1234567-b123-4123-8123-123456789abc" }, ai.options);
    assert.equal(next.limited, false);
  });

  it("one key replays its original result even if a retry changes routing", { timeout: 5000 }, async () => {
    for (const question of [input.question, "Someone hacked my account"]) {
      const m = memoryContext();
      const first = await S.askSophia(m.ctx, trader, { ...input, question });
      const retryQuestion = question === input.question ? "Someone hacked my account" : input.question;
      assert.deepEqual(await S.askSophia(m.ctx, trader, { ...input, question: retryQuestion }), first);
      assert.equal(m.docs(C.messages).length, 2);
    }
  });

  it("account deletion removes request records through the existing usage collection", { timeout: 5000 }, async () => {
    const m = memoryContext();
    await S.askSophia(m.ctx, trader, input);
    assert.ok(m.col(C.usage).has(`${trader.uid}__req__${REQUEST_ID}`));
    await deleteSupportUserData(m.ctx, trader.uid);
    assert.equal(m.docs(C.usage).length, 0);
  });

  it("askSophiaAction passes the form requestId to the service", { timeout: 5000 }, async () => {
    let received: unknown;
    const actions = loadLearningAction("app/app/support/actions.ts", {
      "next/cache": { revalidatePath: () => {} },
      "next/navigation": { redirect: (href: string) => { throw new Error(href); } },
      "@/lib/auth/session": { getSessionUser: async () => trader },
      "@/lib/firestore/admin": {},
      "@/lib/support/admin-config": { privacyOfficer: () => null },
      "@/lib/support/provider": { sophiaRephraser: async () => undefined },
      "@/lib/support/firestore-store": { supportContext: () => memoryContext().ctx },
      "@/lib/support/service": { ...S, askSophia: async (_ctx: unknown, _trader: unknown, data: unknown) => {
        received = data;
        return { chatId: "chat-1", issueId: null, answer: null, limited: false };
      } },
    });
    const form = new FormData();
    form.set("question", input.question);
    form.set("requestId", REQUEST_ID);
    await assert.rejects(actions.askSophiaAction!(form), /\/app\/support\?chat=chat-1/);
    assert.deepEqual(received, { chatId: null, question: input.question, requestId: REQUEST_ID });
  });

  it("the client sends a hidden UUID and disables submission with React form status", () => {
    const source = readFileSync("components/app/support/SophiaAskForm.tsx", "utf8");
    assert.match(source, /<input ref=\{requestId\} type="hidden" name="requestId" value=\{popup \? popupRequestId : undefined\} defaultValue=\{popup \? undefined : ""\} readOnly=\{popup\} \/>/);
    assert.match(source, /crypto\.randomUUID\(\)/);
    assert.match(source, /import \{ useFormStatus \} from "react-dom"/);
    assert.match(source, /const \{ pending \} = useFormStatus\(\)/);
    assert.match(source, /disabled=\{pending\}/);
    assert.match(source, /aria-busy=\{pending\}/);
    assert.match(source, /onSubmit=\{[\s\S]*if \(requestId\.current && !requestId\.current\.value\) \{[\s\S]*requestId\.current\.value = id;[\s\S]*if \(popup\) setPopupRequestId\(id\)/);
    assert.match(source, /onChange=\{[\s\S]*requestId\.current\.value = id;[\s\S]*if \(popup\) setPopupRequestId\(id\)/);
    assert.equal(source.match(/await sophiaAppCheckToken\(\)/g)?.length, 1);
    assert.match(source, /action=\{async \(formData\) => \{[\s\S]*formData\.set\("appCheckToken", await sophiaAppCheckToken\(\)\);\s*const result = await askSophiaAction\(formData\);/);
    assert.match(source, /if \(!popup\) throw error;/, "full-page redirect errors still propagate");
    assert.doesNotMatch(source, /use(?:Layout)?Effect|inFlight/);
  });
});
